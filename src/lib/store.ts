"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  Profile,
  StoreSettings,
  Product,
  InventoryUnit,
  Transaction,
  ServiceTicket,
  UserRole,
  UnitStatus,
  UnitCondition,
} from "@/types";
import { getPortalSnapshot, type PortalSnapshot } from "@/lib/actions/portal";
import { getPublicSnapshot, type PublicSnapshot } from "@/lib/actions/public";
import { resolveSeed, rutePerluSnapshotPenuh } from "@/lib/public-seed";
import {
  createProduct as createProductAction,
  updateProduct as updateProductAction,
  updateProductListing as updateProductListingAction,
} from "@/lib/actions/products";
import { registerUnits, updateUnitStatus as updateUnitStatusAction, updateUnitDetails as updateUnitDetailsAction } from "@/lib/actions/inventory";
import { executeSale as executeSaleAction } from "@/lib/actions/pos";
import {
  createTicket as createTicketAction,
  updateTicket as updateTicketAction,
} from "@/lib/actions/service";
import type { DemoPosSaleParams, DemoTicketData } from "./store-demo.ts";
import { updateStoreSettings as updateStoreSettingsAction } from "@/lib/actions/settings";
import {
  inviteStaff as inviteStaffAction,
  createCustomerAccount as createCustomerAccountAction,
  updateCustomerPassword as updateCustomerPasswordAction,
} from "@/lib/actions/auth";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { deriveUsernameFromEmail } from "@/lib/username";
import { getPortalPathState, prependServiceTicket } from "@/lib/service-ticket-list";
import {
  SESSION_HEARTBEAT_KEY,
  isSessionSupersededBy,
  parseSessionHeartbeat,
  sessionTabId,
  writeSessionHeartbeat,
} from "@/lib/session-tab";

/*
 * Mode live ditentukan oleh sumber yang sama dengan Server Action
 * (isSupabaseConfigured), bukan pembacaan env sendiri yang bisa menyimpang:
 * dulu store hanya melihat URL dan ANON_KEY, jadi project baru yang memakai
 * PUBLISHABLE_KEY membuat store menjalankan mode demo di browser sementara
 * action-nya sudah live. Produksi tetap dipaksa live supaya etalase tidak
 * pernah menampilkan data contoh.
 */
const liveBackendEnabled =
  process.env.NODE_ENV === "production" || isSupabaseConfigured();

/*
 * Mesin mode demo sengaja tidak diimpor statis.
 *
 * Modul itu menarik seluruh data contoh lokal, dan impor statis apa pun
 * dari sini membuat bundler menaruh semuanya ke chunk yang dimuat setiap
 * pengunjung, termasuk production yang tidak pernah menjalankan jalur demo.
 * Dengan import() dinamis, modulnya hanya diunduh saat mode demo benar-benar
 * aktif. Hasilnya di-cache supaya berpindah halaman tidak mengunduh ulang.
 */
let promesModulDemo: Promise<typeof import("./store-demo.ts")> | null = null;
function loadDemoModule() {
  promesModulDemo ??= import("./store-demo.ts");
  return promesModulDemo;
}

const emptyStoreSettings: StoreSettings = {
  id: 1,
  store_name: "",
  description_id: "",
  description_en: "",
  address: "",
  latitude: 0,
  longitude: 0,
  phone_number: "",
  // Kosong berarti footer tidak menampilkan ikon platform itu.
  social_facebook: "",
  social_instagram: "",
  social_x: "",
  social_tiktok: "",
  opening_hours: {
    monday_friday: "",
    saturday_sunday: "",
  },
  updated_at: "",
};

type BackendResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

type SnapshotResult =
  | Awaited<ReturnType<typeof getPortalSnapshot>>
  | Awaited<ReturnType<typeof getPublicSnapshot>>;

function unwrap<T>(result: BackendResult<T>): T {
  if (!result.ok) throw new Error(result.error);
  return result.data;
}

function clearProtectedState(
  setProducts: React.Dispatch<React.SetStateAction<Product[]>>,
  setInventoryUnits: React.Dispatch<React.SetStateAction<InventoryUnit[]>>,
  setTransactions: React.Dispatch<React.SetStateAction<Transaction[]>>,
  setServiceTickets: React.Dispatch<React.SetStateAction<ServiceTicket[]>>,
  setProfiles: React.Dispatch<React.SetStateAction<Profile[]>>,
  setCurrentProfile: React.Dispatch<React.SetStateAction<Profile | null>>,
) {
  setProducts([]);
  setInventoryUnits([]);
  setTransactions([]);
  setServiceTickets([]);
  setProfiles([]);
  setCurrentProfile(null);
}

function applyPublicSnapshot(
  snapshot: PublicSnapshot,
  setStoreSettings: React.Dispatch<React.SetStateAction<StoreSettings>>,
  setProducts: React.Dispatch<React.SetStateAction<Product[]>>,
  setInventoryUnits: React.Dispatch<React.SetStateAction<InventoryUnit[]>>,
  setCurrentProfile: React.Dispatch<React.SetStateAction<Profile | null>>,
  setProductsDeferred: React.Dispatch<React.SetStateAction<boolean>>,
) {
  setCurrentProfile(null);
  setStoreSettings(snapshot.storeSettings);
  setProducts(snapshot.products);
  setInventoryUnits(snapshot.inventoryUnits);
  setProductsDeferred(Boolean(snapshot.productsDeferred));
}

function applyPortalSnapshot(
  snapshot: PortalSnapshot,
  setCurrentRole: React.Dispatch<React.SetStateAction<UserRole>>,
  setCurrentProfile: React.Dispatch<React.SetStateAction<Profile | null>>,
  setStoreSettings: React.Dispatch<React.SetStateAction<StoreSettings>>,
  setProducts: React.Dispatch<React.SetStateAction<Product[]>>,
  setInventoryUnits: React.Dispatch<React.SetStateAction<InventoryUnit[]>>,
  setTransactions: React.Dispatch<React.SetStateAction<Transaction[]>>,
  setServiceTickets: React.Dispatch<React.SetStateAction<ServiceTicket[]>>,
  setProfiles: React.Dispatch<React.SetStateAction<Profile[]>>,
  setSnapshotTruncated: React.Dispatch<React.SetStateAction<boolean>>,
) {
  setCurrentRole(snapshot.profile.role);
  setCurrentProfile(snapshot.profile);
  setStoreSettings(snapshot.storeSettings);
  setProducts(snapshot.products);
  setInventoryUnits(snapshot.inventoryUnits);
  setTransactions(snapshot.transactions);
  setServiceTickets(snapshot.serviceTickets);
  setProfiles(snapshot.profiles);
  setSnapshotTruncated(snapshot.truncated ?? false);
}

/*
 * publicSeed diisi layout area publik dengan hasil getPublicSnapshot di server,
 * supaya render pertama sudah berisi etalase. Tanpa itu, useState di bawah
 * selalu mulai dari kosong di mode live dan loadLiveData baru mengisi layar
 * setelah useEffect jalan, sehingga HTML yang dikirim ke crawler kosong
 * ("0 unit ada di toko", jam buka dan telepon kosong).
 *
 * Seed hanya berisi data yang memang sudah publik: purchase_cost sudah
 * dinolkan dan IMEI sudah disensor oleh getPublicSnapshot. Portal tidak
 * mengirim seed, jadi ia tetap pakai getPortalSnapshot yang butuh sesi.
 */
export function useAtCellStore(publicSeed?: PublicSnapshot | null) {
  const pathname = usePathname() ?? "/";
  // Mode demo sudah ditangani resolveSeed dari argumen liveBackend, jadi seed
  // tidak perlu difilter lagi di sini: jepit yang sama dua kali hanya
  // membuat aturan ini terlihat seperti dua aturan terpisah.
  const seed = publicSeed;
  const [mounted, setMounted] = useState(false);
  const [isHydrating, setIsHydrating] = useState(true);
  const [backendError, setBackendError] = useState<string | null>(null);
  // Mode demo juga mulai dari kosong, seperti mode live. Isinya baru datang
  // dari hydrateDemoFromLocalStorage di effect. "admin" hanya tebakan awal
  // sebelum hydrate selesai, dan currentProfile menunggu hasil hydrate.
  const [currentRole, setCurrentRole] = useState<UserRole>(
    liveBackendEnabled ? "customer" : "admin"
  );
  const [currentProfile, setCurrentProfile] = useState<Profile | null>(null);
  const [storeSettings, setStoreSettings] = useState<StoreSettings>(
    resolveSeed(
      seed,
      liveBackendEnabled,
      (s) => s.storeSettings,
      emptyStoreSettings,
      emptyStoreSettings
    )
  );
  const [products, setProducts] = useState<Product[]>(
    resolveSeed(seed, liveBackendEnabled, (s) => s.products, [], [])
  );
  const [inventoryUnits, setInventoryUnits] = useState<InventoryUnit[]>(
    resolveSeed(seed, liveBackendEnabled, (s) => s.inventoryUnits, [], [])
  );
  // True selama seed awal sengaja dipangkas layout karena rute awal
  // pengunjung tidak membaca produk dan unit. Konsumen seperti widget
  // chat memakainya supaya tidak menjawab dari daftar kosong.
  const [productsDeferred, setProductsDeferred] = useState<boolean>(
    liveBackendEnabled ? Boolean(seed?.productsDeferred) : false
  );
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [serviceTickets, setServiceTickets] = useState<ServiceTicket[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  // Snapshot portal membatasi jumlah baris yang dimuat (500 transaksi/tiket
  // terbaru). Flag ini diteruskan ke UI supaya total di dashboard/laporan
  // tidak disajikan sebagai total sepanjang masa bila data terpotong.
  const [snapshotTruncated, setSnapshotTruncated] = useState(false);
  const loadRequestId = useRef(0);
  // Seed publik dibaca lewat ref supaya loadLiveData bisa memutuskan
  // melewati pengambilan kedua tanpa seed ikut masuk dependency callback.
  // StoreProvider di root layout tidak pernah mengganti seed setelah mount,
  // jadi nilai awal ref ini adalah nilai yang benar untuk seluruh umur tab.
  const publicSeedRef = useRef<PublicSnapshot | null | undefined>(seed);
  const sudahLewatMuatAwalRef = useRef(false);
  // Snapshot publik penuh sudah berada di state store, dari seed utuh
  // atau dari pengambilan saat memasuki rute data. Ref ini mencegah
  // pengambilan ulang yang sama saat pengunjung keluar dan masuk lagi
  // ke rute data dalam umur tab yang sama.
  const snapshotPenuhDimuatRef = useRef(false);
  // Identitas tab ini untuk penanda sesi antar-tab (src/lib/session-tab.ts).
  // Cookie sesi adalah satu untuk seluruh browser, jadi login di tab lain
  // mengganti sesi tab ini diam-diam sampai tab ini memuat ulang snapshot.
  // ID tab dibaca dari singleton modul itu supaya daftar dependency
  // loadLiveData tetap hanya berisi boolean turunan pathname.
  const appliedProfileIdRef = useRef<string | null>(null);
  const lastRevalidateRef = useRef(0);
  const [sessionSupersededRole, setSessionSupersededRole] =
    useState<UserRole | null>(null);

  /*
   * Yang menentukan hasil loadLiveData hanya tiga boolean turunan:
   * apakah halaman ini halaman login, apakah ini area portal, dan
   * apakah rute ini rute data yang membutuhkan snapshot penuh.
   * Ketiganya dihitung di luar callback supaya identity useCallback
   * tidak ikut berubah setiap kali pathname berubah. Boolean ketiga
   * yang membuat navigasi lunak dari rute teks ke katalog mengambil
   * snapshot penuh sekali, tanpa ikut berubah saat ganti locale di
   * dalam rute data yang sama.
   *
   * Sebelumnya dependensinya `pathname` mentah, jadi effect di bawah ikut
   * jalan lagi pada setiap perpindahan halaman, termasuk saat hanya segmen
   * locale yang berubah dari /id ke /en. Snapshot publik maupun portal tidak
   * punya parameter bahasa sama sekali, sehingga hasil bacaannya untuk kedua
   * locale itu identik byte per byte, jadi pemanggilan ulang hanya mengulang
   * query yang jawabannya sudah ada: satu permintaan jaringan dan satu putaran
   * tiga query Postgres yang tidak menghasilkan apa pun.
   */
  const { isLoginPath, isPortalPath } = getPortalPathState(pathname);
  const perluSnapshotPenuh = rutePerluSnapshotPenuh(pathname);

  const loadLiveData = useCallback(async (tampilkanLoading = true) => {
    if (!liveBackendEnabled) return;
    const requestId = ++loadRequestId.current;

    // Refresh latar belakang (tab kembali fokus) tidak boleh mengedipkan
    // status loading penuh ke seluruh konsumen store.
    if (tampilkanLoading) setIsHydrating(true);
    setBackendError(null);

    const isPortalHost =
      typeof window !== "undefined" &&
      /^(login|portal)\./i.test(window.location.hostname);
    if (isLoginPath) {
      appliedProfileIdRef.current = null;
      setSessionSupersededRole(null);
      setCurrentRole("customer");
      setProductsDeferred(false);
      setStoreSettings(emptyStoreSettings);
      clearProtectedState(setProducts, setInventoryUnits, setTransactions, setServiceTickets, setProfiles, setCurrentProfile);
      setMounted(true);
      setIsHydrating(false);
      return;
    }

    const bacaSnapshotPortal = isPortalPath || isPortalHost;

    /*
     * Pengambilan publik pertama dilewati kalau layout sudah mengirim seed.
     * Seed itu hasil getPublicSnapshot() yang sama di server, jadi memanggil
     * action yang sama dari browser hanya menggandakan query database dan
     * memicu satu render ulang penuh sesaat setelah halaman tampil.
     * Panggilan berikutnya (tombol coba lagi pada banner galat) tetap
     * mengambil data segar karena penanda muat awal sudah terlewati.
     * Jalur portal tidak ikut dilewati: seed publik tidak pernah berisi
     * data terproteksi yang dibutuhkan portal.
     *
     * Pengecualian seed terpangkas: bila seed awal rute teks bertanda
     * productsDeferred dan navigasi lunak sekarang memasuki katalog
     * atau trade-in, snapshot penuh wajib diambil sekali di sini.
     * Sesudah itu ref snapshotPenuhDimuat mencegah pengambilan ulang
     * saat pengunjung keluar dan masuk lagi ke rute data.
     */
    const muatAwal = !sudahLewatMuatAwalRef.current;
    sudahLewatMuatAwalRef.current = true;
    const seedDitunda = Boolean(publicSeedRef.current?.productsDeferred);
    if (
      !bacaSnapshotPortal &&
      publicSeedRef.current &&
      (muatAwal || snapshotPenuhDimuatRef.current) &&
      (!seedDitunda || !perluSnapshotPenuh)
    ) {
      if (!seedDitunda) snapshotPenuhDimuatRef.current = true;
      setMounted(true);
      setIsHydrating(false);
      return;
    }

    let result: SnapshotResult;
    try {
      result = bacaSnapshotPortal ? await getPortalSnapshot() : await getPublicSnapshot();
    } catch {
      if (requestId !== loadRequestId.current) return;
      appliedProfileIdRef.current = null;
      setSessionSupersededRole(null);
      setBackendError("Backend sedang tidak dapat dihubungi. Coba lagi sebentar.");
      // Seed publik yang sudah tampil tidak boleh dikosongkan karena
      // pengambilan ulang gagal. Pengunjung tetap melihat etalase terakhir
      // yang sah, dan banner galat memberi tahu bahwa data itu mungkin
      // sudah tidak terbaru. Portal tetap dikosongkan: snapshot portal yang
      // gagal berarti sesi atau peran tidak terverifikasi, jadi data
      // terproteksi lama tidak boleh bertahan di layar.
      if (!bacaSnapshotPortal && publicSeedRef.current) {
        setMounted(true);
        setIsHydrating(false);
        return;
      }
      setStoreSettings(emptyStoreSettings);
      clearProtectedState(setProducts, setInventoryUnits, setTransactions, setServiceTickets, setProfiles, setCurrentProfile);
      setMounted(true);
      setIsHydrating(false);
      return;
    }
    if (requestId !== loadRequestId.current) return;
    if (!result.ok) {
      appliedProfileIdRef.current = null;
      setSessionSupersededRole(null);
      setBackendError(result.error);
      // Alasan yang sama seperti jalur catch di atas: seed publik tetap
      // ditampilkan apa adanya, hanya portal yang dikosongkan.
      if (!bacaSnapshotPortal && publicSeedRef.current) {
        setMounted(true);
        setIsHydrating(false);
        return;
      }
      setStoreSettings(emptyStoreSettings);
      clearProtectedState(setProducts, setInventoryUnits, setTransactions, setServiceTickets, setProfiles, setCurrentProfile);
      setMounted(true);
      setIsHydrating(false);
      return;
    }

    if (isPortalPath) {
      applyPortalSnapshot(
        result.data as PortalSnapshot,
        setCurrentRole,
        setCurrentProfile,
        setStoreSettings,
        setProducts,
        setInventoryUnits,
        setTransactions,
        setServiceTickets,
        setProfiles,
        setSnapshotTruncated
      );
      // Snapshot ini baru saja membaca cookie sesi yang berlaku sekarang,
      // jadi identitas inilah yang sah untuk tab ini hari ini. Menulisnya
      // membuat tab lain yang masih memegang identitas lama sadar sesinya
      // sudah digantikan, alih-alih menunggu refresh yang mengubah role
      // tanpa penjelasan.
      const profile = (result.data as PortalSnapshot).profile;
      appliedProfileIdRef.current = profile.id;
      setSessionSupersededRole(null);
      writeSessionHeartbeat({
        tabId: sessionTabId(),
        profileId: profile.id,
        role: profile.role,
        savedAt: Date.now(),
      });
    } else {
      appliedProfileIdRef.current = null;
      setCurrentRole("customer");
      applyPublicSnapshot(
        result.data as PublicSnapshot,
        setStoreSettings,
        setProducts,
        setInventoryUnits,
        setCurrentProfile,
        setProductsDeferred
      );
      snapshotPenuhDimuatRef.current = true;
      setTransactions([]);
      setServiceTickets([]);
      setProfiles([]);
    }

    setMounted(true);
    setIsHydrating(false);
  }, [isLoginPath, isPortalPath, perluSnapshotPenuh]);

  useEffect(() => {
    if (liveBackendEnabled) {
      const liveFrame = window.requestAnimationFrame(() => {
        void loadLiveData();
      });
      return () => window.cancelAnimationFrame(liveFrame);
    }

    const frame = window.requestAnimationFrame(() => {
      void loadDemoModule()
        .then((demo) =>
          demo.hydrateDemoFromLocalStorage({
            setCurrentRole,
            setCurrentProfile,
            setStoreSettings,
            setProducts,
            setInventoryUnits,
            setTransactions,
            setServiceTickets,
            setProfiles,
            setMounted,
          })
        )
        .catch((error) => {
          // Chunk demo gagal diunduh: halaman tetap dipakai, tapi tanpa isi.
          console.warn("Gagal memuat modul demo:", error);
          setMounted(true);
        })
        // Jalur live mematikan isHydrating di loadLiveData, jalur demo tidak.
        // Tanpa ini form pengaturan terkunci selamanya dan halaman lacak
        // menampilkan "Mencari..." tanpa akhir di mode demo.
        .finally(() => setIsHydrating(false));
    });

    return () => window.cancelAnimationFrame(frame);
  }, [loadLiveData]);

  // Tab lain yang baru memuat snapshot menulis identitas sesi terbarunya.
  // Event storage hanya sampai ke tab lain, jadi tab penulis tidak ikut
  // terbangun sendiri. Bila identitas itu bukan milik tab ini, tab ini
  // sudah digantikan dan sidebar menampilkannya sebagai peringatan,
  // bukan membiarkan menu mengarah ke halaman role lama yang ditolak proxy.
  useEffect(() => {
    if (!liveBackendEnabled) return;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== SESSION_HEARTBEAT_KEY) return;
      const heartbeat = parseSessionHeartbeat(event.newValue);
      if (!heartbeat) return;
      if (
        isSessionSupersededBy(appliedProfileIdRef.current, sessionTabId(), heartbeat)
      ) {
        setSessionSupersededRole(heartbeat.role as UserRole);
      } else if (heartbeat.profileId === appliedProfileIdRef.current) {
        setSessionSupersededRole(null);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Kembali fokus berarti pengguna baru berpindah tab, persis momen ketika
  // tab ini paling mungkin sudah digantikan login di tab lain. Muat ulang
  // snapshot (live) atau state demo (sumber demo yang sama antar-tab)
  // supaya role dan menu mengikuti sesi yang sebenarnya berlaku, dengan
  // jeda minimum agar berpindah tab cepat tidak membanjiri server.
  useEffect(() => {
    const revalidate = () => {
      const now = Date.now();
      if (now - lastRevalidateRef.current < 4000) return;
      lastRevalidateRef.current = now;
      if (liveBackendEnabled) {
        const onPortalHost = /^(login|portal)\./i.test(window.location.hostname);
        if (!isPortalPath && !onPortalHost) return;
        void loadLiveData(false);
        return;
      }
      void loadDemoModule()
        .then((demo) =>
          demo.hydrateDemoFromLocalStorage({
            setCurrentRole,
            setCurrentProfile,
            setStoreSettings,
            setProducts,
            setInventoryUnits,
            setTransactions,
            setServiceTickets,
            setProfiles,
            setMounted,
          }),
        )
        .catch(() => {
          // Chunk demo gagal diunduh saat revalidasi: state sekarang tetap
          // dipakai, sama seperti jalur awal yang gagal.
        });
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") revalidate();
    };
    window.addEventListener("focus", revalidate);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", revalidate);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [loadLiveData, isPortalPath]);

  const refresh = useCallback(async () => {
    if (liveBackendEnabled) await loadLiveData();
  }, [loadLiveData]);

  const updateRole = async (newRole: UserRole) => {
    if (liveBackendEnabled) return;
    const demo = await loadDemoModule();
    demo.demoUpdateRole(profiles, newRole, setCurrentRole, setCurrentProfile);
  };

  const updateStoreSettings = async (newSettings: Partial<StoreSettings>) => {
    if (liveBackendEnabled) {
      const updated = unwrap(
        await updateStoreSettingsAction({
          store_name: newSettings.store_name,
          description_id: newSettings.description_id,
          description_en: newSettings.description_en,
          address: newSettings.address,
          latitude: newSettings.latitude,
          longitude: newSettings.longitude,
          maps_url: newSettings.maps_url,
          phone_number: newSettings.phone_number,
          whatsapp_number: newSettings.whatsapp_number,
          owner_name: newSettings.owner_name,
          // Tanpa empat baris ini, kolom sosmed tidak pernah dikirim ke
          // server action, jadi Admin mengisi form tapi tidak tersimpan.
          social_facebook: newSettings.social_facebook,
          social_instagram: newSettings.social_instagram,
          social_x: newSettings.social_x,
          social_tiktok: newSettings.social_tiktok,
          opening_hours: newSettings.opening_hours,
        })
      );
      setStoreSettings(updated);
      return updated;
    }

    const demo = await loadDemoModule();
    return demo.demoUpdateStoreSettings(storeSettings, newSettings, setStoreSettings);
  };

  const addProduct = async (
    newProduct: Omit<Product, "id" | "created_at">
  ): Promise<Product> => {
    if (liveBackendEnabled) {
      const created = unwrap(
        await createProductAction({
          brand: newProduct.brand,
          model_name: newProduct.model_name,
          specs: newProduct.specs,
          default_price: newProduct.default_price,
          image_url: newProduct.image_url,
          official_images: newProduct.official_images ?? [],
          second_images: newProduct.second_images ?? [],
          is_active: true,
        })
      );
      setProducts((prev) => [created, ...prev]);
      return created;
    }

    const demo = await loadDemoModule();
    return demo.demoAddProduct(newProduct, setProducts);
  };

  const updateProduct = async (
    id: number,
    updates: Partial<Product>
  ): Promise<Product | undefined> => {
    if (liveBackendEnabled) {
      const updated = unwrap(
        await updateProductAction(id, {
          brand: updates.brand,
          model_name: updates.model_name,
          specs: updates.specs,
          default_price: updates.default_price,
          image_url: updates.image_url,
          official_images: updates.official_images,
          second_images: updates.second_images,
        })
      );
      setProducts((prev) => prev.map((product) => (product.id === id ? updated : product)));
      return updated;
    }

    const demo = await loadDemoModule();
    return demo.demoUpdateProduct(id, updates, products, setProducts);
  };

  const addInventoryUnits = async (
    productId: number,
    condition: UnitCondition,
    purchaseCost: number,
    sellingPrice: number,
    imeis: string[]
  ): Promise<InventoryUnit[]> => {
    if (liveBackendEnabled) {
      const created = unwrap(
        await registerUnits({
          productId,
          condition,
          purchaseCost,
          sellingPrice,
          imeis,
        })
      );
      setInventoryUnits((prev) => [...created, ...prev]);
      return created;
    }

    const demo = await loadDemoModule();
    return demo.demoAddInventoryUnits(
      inventoryUnits,
      productId,
      condition,
      purchaseCost,
      sellingPrice,
      imeis,
      setInventoryUnits
    );
  };

  const addBatchIMEI = (
    productId: number,
    imeis: string[],
    condition: UnitCondition,
    purchaseCost: number,
    sellingPrice: number
  ) => addInventoryUnits(productId, condition, purchaseCost, sellingPrice, imeis);

  const updateUnitStatus = async (
    unitId: number,
    status: UnitStatus
  ): Promise<void> => {
    if (liveBackendEnabled) {
      const updated = unwrap(await updateUnitStatusAction({ unitId, status }));
      setInventoryUnits((prev) => prev.map((unit) => (unit.id === unitId ? updated : unit)));
      return;
    }

    const demo = await loadDemoModule();
    return demo.demoUpdateUnitStatus(inventoryUnits, unitId, status, setInventoryUnits);
  };

  const updateUnitDetails = async (input: {
    unitId: number;
    condition: UnitCondition;
    sellingPrice: number;
  }): Promise<BackendResult<InventoryUnit>> => {
    if (liveBackendEnabled) {
      const result = await updateUnitDetailsAction(input);
      if (result.ok) {
        setInventoryUnits((prev) => prev.map((unit) => (unit.id === result.data.id ? result.data : unit)));
      }
      return result;
    }
    const demo = await loadDemoModule();
    try {
      const updated = demo.demoUpdateUnitDetails(
        inventoryUnits,
        input.unitId,
        input.condition,
        input.sellingPrice,
        setInventoryUnits
      );
      return { ok: true, data: updated };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : "Gagal memperbaiki data unit. Coba lagi.",
      };
    }
  };

  const executePosSale = async (params: DemoPosSaleParams): Promise<Transaction> => {
    if (liveBackendEnabled) {
      const transaction = unwrap(
        await executeSaleAction({
          unitId: params.unitId,
          customerId: params.customerId,
          customerName: params.customerName,
          customerPhone: params.customerPhone,
          paymentMethod: params.paymentMethod,
          warrantyDurationMonths: params.warrantyDurationMonths,
          tradeIn: params.tradeIn
            ? {
                ...params.tradeIn,
                gradingDetails: params.tradeIn.gradingDetails ?? {},
              }
            : undefined,
        })
      );
      setTransactions((prev) => [transaction, ...prev]);
      // Unit trade-in dibuat server dan baru terlihat lewat refresh(), jadi di
      // sini cukup menandai unit yang terjual.
      setInventoryUnits((prev) =>
        prev.map((unit) =>
          unit.id === params.unitId ? { ...unit, status: "sold" } : unit
        )
      );
      // Data lokal di atas sudah memperbarui transaksi dan stok. Refresh penuh
      // hanya konsistensi latar belakang; kegagalannya tidak boleh membuat
      // penjualan yang sudah tercatat tampak gagal di kasir.
      void refresh();
      return transaction;
    }

    const demo = await loadDemoModule();
    return demo.demoExecutePosSale(inventoryUnits, params, setInventoryUnits, setTransactions);
  };

  const createServiceTicket = async (
    ticketData: DemoTicketData
  ): Promise<ServiceTicket> => {
    if (liveBackendEnabled) {
      const created = unwrap(
        await createTicketAction({
          customerName: ticketData.customerName,
          customerPhone: ticketData.customerPhone,
          deviceModel: ticketData.deviceModel,
          imeiOrSn: ticketData.imeiOrSn,
          issueNotes: ticketData.issueNotes,
          technicianId: ticketData.technicianId,
          photoUrls: ticketData.photoUrls ?? [],
        })
      );
      setServiceTickets((prev) => prependServiceTicket(prev, created));
      return created;
    }

    const demo = await loadDemoModule();
    return demo.demoCreateServiceTicket(serviceTickets, ticketData, setServiceTickets);
  };

  const updateServiceTicket = async (
    ticketId: number | string,
    updates: Partial<ServiceTicket>,
    // FR-B-04: konfirmasi serah terima. Hanya dipakai saat transisi ke
    // picked_up; pemanggil lain tidak perlu mengirimnya.
    opts?: { notaConfirmed?: boolean }
  ): Promise<void> => {
    if (liveBackendEnabled) {
      const current = serviceTickets.find((ticket) => String(ticket.id) === String(ticketId));
      if (!current) throw new Error("Tiket servis tidak ditemukan. Muat ulang halaman lalu cari lagi, data mungkin sudah berubah.");
      const updated = unwrap(
        await updateTicketAction({
          ticketId: Number(ticketId),
          repairStatus: updates.repair_status ?? current.repair_status,
          sparepartFee: updates.sparepart_fee,
          laborFee: updates.labor_fee,
          technicianNotes: updates.technician_notes ?? updates.issue_notes,
          // Opsional di updateTicketSchema, jadi undefined berarti "jangan
          // sentuh kolom ini" dan tiket lama yang belum punya rincian tetap
          // bisa diperbarui tanpa mengirim apa pun.
          costBreakdown: updates.cost_breakdown,
          photoUrls: updates.photo_urls,
          notaConfirmed: opts?.notaConfirmed,
        })
      );
      setServiceTickets((prev) =>
        prev.map((ticket) => (String(ticket.id) === String(ticketId) ? updated : ticket))
      );
      return;
    }

    const demo = await loadDemoModule();
    return demo.demoUpdateServiceTicket(serviceTickets, ticketId, updates, setServiceTickets, opts);
  };

  const addStaff = async (
    name: string,
    role: UserRole,
    phone: string,
    email: string,
    password?: string,
    username?: string
  ): Promise<Profile | undefined> => {
    if (liveBackendEnabled) {
      if (role === "customer") {
        throw new Error("Akun staf hanya dapat dibuat untuk admin, sales, atau teknisi.");
      }
      if (!password || password.length < 8) {
        throw new Error("Kata sandi staf minimal 8 karakter.");
      }
      // Login portal memakai username, jadi staf wajib punya username eksplisit.
      // Kalau form tidak mengirimnya, turunkan dari email dengan aturan yang
      // sama seperti impor pelanggan (src/lib/username.ts).
      const finalUsername = (username ?? deriveUsernameFromEmail(email)).trim();
      if (finalUsername.length < 3) {
        throw new Error("Username staf minimal 3 karakter.");
      }
      const result = await inviteStaffAction({
        fullName: name,
        email,
        username: finalUsername,
        password,
        phoneNumber: phone,
        role,
      });
      if (!result.ok) throw new Error(result.error);
      await refresh();
      return undefined;
    }

    const demo = await loadDemoModule();
    return demo.demoAddStaff(name, role, phone, email, password, username, setProfiles);
  };

  const addCustomer = async (
    name: string,
    phone: string,
    password: string,
    username: string
  ): Promise<Profile | undefined> => {
    if (liveBackendEnabled) {
      const result = await createCustomerAccountAction({
        fullName: name,
        phoneNumber: phone,
        password,
        username,
      });
      if (!result.ok) throw new Error(result.error);
      await refresh();
      return undefined;
    }

    const demo = await loadDemoModule();
    if (profiles.some((profile) => profile.username === username)) {
      throw new Error("Username sudah dipakai. Coba username lain.");
    }
    return demo.demoAddCustomer(name, phone, password, username, setProfiles);
  };

  const updateCustomerPassword = async (
    userId: string,
    password: string
  ): Promise<void> => {
    if (liveBackendEnabled) {
      const result = await updateCustomerPasswordAction(userId, password);
      if (!result.ok) throw new Error(result.error);
      return;
    }
    // Mode demo tidak punya sesi auth dan memang tidak menyimpan kata sandi
    // (lihat demoAddCustomer), jadi tidak ada yang perlu diubah. Terima saja
    // supaya alur UI tetap bisa dicoba di demo.
    void userId;
    void password;
  };

  const updateProductListing = async (
    id: number,
    updates: { default_price: number; official_images: string[] }
  ): Promise<Product | undefined> => {
    if (liveBackendEnabled) {
      const updated = unwrap(
        await updateProductListingAction(id, {
          default_price: updates.default_price,
          official_images: updates.official_images,
        })
      );
      setProducts((prev) => prev.map((product) => (product.id === id ? updated : product)));
      return updated;
    }
    // Mode demo: tidak ada kolom yang dilindungi; pakai jalur edit produk
    // yang sudah ada supaya halaman Etalase & Harga bisa dicoba di demo.
    const demo = await loadDemoModule();
    return demo.demoUpdateProduct(
      id,
      { default_price: updates.default_price, official_images: updates.official_images },
      products,
      setProducts
    );
  };

  const resetToDefault = async () => {
    if (liveBackendEnabled) return;
    const demo = await loadDemoModule();
    demo.demoResetToDefault({
      setCurrentRole,
      setCurrentProfile,
      setStoreSettings,
      setProducts,
      setInventoryUnits,
      setTransactions,
      setServiceTickets,
      setProfiles,
    });
  };

  return {
    mounted,
    isHydrating,
    snapshotTruncated,
    backendError,
    sessionSupersededRole,
    isLiveBackend: liveBackendEnabled,
    refresh,
    currentRole,
    currentProfile,
    updateRole,
    switchRole: updateRole,
    storeSettings,
    updateStoreSettings,
    products,
    productsDeferred,
    addProduct,
    updateProduct,
    updateProductListing,
    inventoryUnits,
    addInventoryUnits,
    addBatchIMEI,
    updateUnitStatus,
    updateUnitDetails,
    transactions,
    executePosSale,
    processSale: executePosSale,
    serviceTickets,
    createServiceTicket,
    updateServiceTicket,
    profiles,
    addStaff,
    addCustomer,
    updateCustomerPassword,
    resetToDefault,
    resetToInitialData: resetToDefault,
  };
}
