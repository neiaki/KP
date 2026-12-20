import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createServerClient, parseCookieHeader } from "@supabase/ssr";
import {
  getSupabaseAnonKey,
  getSupabaseCookieDomain,
  getSupabaseUrl,
} from "@/lib/supabase/config";
import { authCookieOptions } from "@/lib/supabase/cookie-options";
import {
  canAccessPortalPath,
  defaultPortalPath,
  isPortalLoginPath,
  isAuthSessionMissingError,
  normalizePathname,
} from "@/lib/access";
import { buildContentSecurityPolicy, createNonce } from "@/lib/csp";
import type { UserRole } from "@/types";

function copyCookies(source: NextResponse, target: NextResponse) {
  source.cookies.getAll().forEach((cookie) => target.cookies.set(cookie));
}

export async function proxy(request: NextRequest) {
  // Semua keputusan guard dan rewrite di bawah memakai pathname ternormalisasi
  // (decode persen per segmen, lihat normalizePathname di access.ts), supaya
  // tafsir proxy tidak berbeda dari tafsir router untuk path ter-encode.
  const pathname = normalizePathname(request.nextUrl.pathname);

  /*
   * Nonce dibuat satu kali per permintaan lalu dipasang ke header request dan
   * header respons. Next.js membaca nonce dari header request waktu merender,
   * jadi cukup memasang di respons akan membuat seluruh skrip hydration ditolak
   * browser dan halaman tampil kosong.
   */
  const nonce = createNonce();
  const csp = buildContentSecurityPolicy({
    nonce,
    isDevelopment: process.env.NODE_ENV === "development",
    supabaseUrl: getSupabaseUrl() || null,
  });
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  // Pathname mentah untuk layout publik: layout tidak menerima pathname
  // dan tidak dirender ulang saat soft navigation, jadi keputusan seed
  // rute awal harus dibawa dari proxy. Nilai ini selalu ditimpa di sini
  // supaya header dari klien tidak bisa memengaruhinya.
  requestHeaders.set("x-pathname", pathname);

  // Setiap NextResponse yang meneruskan rantai harus membawa header di atas,
  // sedangkan respons yang dibuat sendiri cukup memasang CSP di sisi respons.
  const continueChain = () => NextResponse.next({ request: { headers: requestHeaders } });
  const rewriteTo = (target: URL) =>
    NextResponse.rewrite(target, { request: { headers: requestHeaders } });
  const withCsp = (res: NextResponse) => {
    res.headers.set("Content-Security-Policy", csp);
    return withSecurityHeaders(res);
  };

  /**
   * Header keamanan tambahan yang dipasang pada setiap respons HTML/API.
   * Tidak pernah menyinggung nilai environment atau rahasia.
   */
  const withSecurityHeaders = (res: NextResponse) => {
    // Redirect tidak boleh di-cache per-URL oleh browser/proxy: tujuan
    // redirect guard bergantung sesi, dan URL yang sama harus selalu
    // dievaluasi ulang.
    if (res.status >= 300 && res.status < 400) {
      res.headers.set("Cache-Control", "no-store");
    }
    // Portal staf tidak pernah boleh disimpan cache bersama, apa pun
    // statusnya. Halaman publik tidak disentuh: cache statisnya sah.
    if (pathname.startsWith("/portal")) {
      res.headers.set("Cache-Control", "private, no-cache, no-store");
    }
    res.headers.set("X-Content-Type-Options", "nosniff");
    res.headers.set("X-Frame-Options", "DENY");
    res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    res.headers.set(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=(), payment=()"
    );
    return res;
  };
  // Hostname terparse dari URL permintaan, bukan header Host yang dipotong
  // manual di titik dua pertama: cara itu salah untuk host IPv6 berkurung
  // ("[::1]:3000" menjadi "[") dan untuk userinfo. request.nextUrl.hostname mengikuti
  // Host/x-forwarded-host yang ditulis proxy depan (kasus N9), jadi tafsir
  // hostname selalu sama dengan origin yang dipakai cabang terpercaya.
  const hostname = request.nextUrl.hostname.toLowerCase();
  // Redirect absolut tidak boleh dibangun dari Host yang belum divalidasi:
  // request.url mengikuti Host/x-forwarded-host dari permintaan. Host di
  // luar daftar ini memakai origin kanonik situs. Loopback IPv6 adalah
  // padanan "::1" dari localhost: parser URL memberi "[::1]" (sebagian
  // runtime memberi "::1" tanpa kurung), keduanya mewakili host yang sama.
  const hostTerpercaya =
    hostname === "atcell.my.id" ||
    hostname.endsWith(".atcell.my.id") ||
    hostname === "localhost" ||
    hostname === "[::1]" ||
    hostname === "::1" ||
    hostname.endsWith(".vercel.app");
  // Origin kanonik untuk Host yang tidak dikenali: pakai SITE_URL operator
  // bila ada (Coolify di domain lain, dev via IP LAN), bukan memaksa domain
  // produksi. Nilai ini datang dari env, bukan dari request, jadi tetap aman
  // dipakai untuk redirect absolut.
  const originEnv = (process.env.SITE_URL ?? process.env.NEXT_PUBLIC_SITE_URL ?? "").trim();
  let originKanonik = "https://atcell.my.id";
  if (originEnv) {
    try {
      const u = new URL(originEnv);
      if (u.protocol === "https:" || u.protocol === "http:") originKanonik = u.origin;
    } catch {
      /* nilai env bukan URL: pakai bawaan */
    }
  }
  const canonicalOrigin = hostTerpercaya
    ? request.nextUrl.origin
    : originKanonik;
  const absoluteUrl = (path: string) => new URL(path, `${canonicalOrigin}/`);

  // Check if request comes from login subdomain (e.g. login.atcell.my.id or login.localhost:3000)
  const isLoginSubdomain =
    hostname.startsWith("login.") ||
    hostname.startsWith("portal.");

  let response: NextResponse;
  let effectivePathname = pathname;
  if (isLoginSubdomain) {
    // Subdomain login mengarah ke halaman login publik ber-locale.
    // /portal/login lama ikut dipetakan ke /id/login agar bookmark tetap jalan.
    if (pathname === "/" || pathname === "") {
      // Pertahankan query (?next=...) seperti cabang rewrite portal di bawah.
      const keLogin = new URL("/id/login", request.url);
      keLogin.search = request.nextUrl.search;
      response = rewriteTo(keLogin);
      effectivePathname = "/id/login";
    } else if (isPortalLoginPath(pathname)) {
      if (pathname === "/portal/login" || pathname.startsWith("/portal/login/")) {
        const keLogin = new URL(pathname.replace("/portal/login", "/id/login"), request.url);
        keLogin.search = request.nextUrl.search;
        response = rewriteTo(keLogin);
        effectivePathname = "/id/login";
      } else {
        // Login locale pada subdomain boleh dilayani tanpa rewrite.
        response = continueChain();
        effectivePathname = pathname;
      }
    } else if (/^\/(id|en)(?:\/|$)/.test(pathname)) {
      response = continueChain();
      effectivePathname = pathname;
    } else if (!pathname.startsWith("/portal")) {
      // URL tetap terlihat bersih di browser, tetapi guard memakai path internal.
      const target = new URL(`/portal${pathname}`, request.url);
      target.search = request.nextUrl.search;
      response = rewriteTo(target);
      effectivePathname = `/portal${pathname}`;
    } else {
      response = continueChain();
    }
  } else if (pathname === "/" || pathname === "") {
    // Root redirect to default locale /id
    return withCsp(NextResponse.redirect(absoluteUrl("/id")));
  } else if (pathname === "/portal/login" || pathname.startsWith("/portal/login/")) {
    // URL login lama pindah ke rute publik ber-locale. Query string dipertahankan.
    const url = request.nextUrl.clone();
    url.pathname = pathname.replace("/portal/login", "/id/login");
    return withCsp(NextResponse.redirect(url));
  } else {
    response = continueChain();
  }

  // Refresh sesi Supabase sebelum request diproses. Guard hanya aktif ketika
  // env live terpasang; mode demo lokal tetap bisa memakai data mock.
  const supabaseUrl = getSupabaseUrl();
  const supabaseAnonKey = getSupabaseAnonKey();
  if (supabaseUrl && supabaseAnonKey) {
    const cookieDomain = getSupabaseCookieDomain();
    const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
      cookieOptions: authCookieOptions(),
      cookies: {
        getAll() {
          return parseCookieHeader(request.cookies.toString());
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set(
              name,
              value,
              cookieDomain ? { ...options, domain: cookieDomain } : options
            );
          });
        },
      },
    });

    const isPublicLoginPath = isPortalLoginPath(effectivePathname);
    const isPortalRequest =
      effectivePathname.startsWith("/portal") ||
      (isLoginSubdomain && !isPublicLoginPath);

    if (isPortalRequest && !isPublicLoginPath) {
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      // getUser() mengembalikan AuthSessionMissingError ketika cookie tidak
      // ada. Itu kondisi normal untuk request anonim, bukan kegagalan backend.
      const sessionMissing = isAuthSessionMissingError(userError);
      if (userError && !sessionMissing) {
        const unavailable = new NextResponse("Backend autentikasi sedang tidak tersedia.", {
          status: 503,
        });
        copyCookies(response, unavailable);
        return withCsp(unavailable);
      }

      if (!user) {
        const loginUrl = absoluteUrl("/id/login");
        loginUrl.searchParams.set(
          "next",
          `${effectivePathname}${request.nextUrl.search}`
        );
        const redirect = NextResponse.redirect(loginUrl);
        copyCookies(response, redirect);
        return withCsp(redirect);
      }

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .single();

      if (profileError || !profile) {
        const forbidden = new NextResponse("Profil pengguna tidak ditemukan.", {
          status: 403,
        });
        copyCookies(response, forbidden);
        return withCsp(forbidden);
      }

      const role = profile.role as UserRole;
      if (!canAccessPortalPath(effectivePathname, role)) {
        const redirect = NextResponse.redirect(absoluteUrl(defaultPortalPath(role)));
        copyCookies(response, redirect);
        return withCsp(redirect);
      }
    } else {
      // Refresh sesi untuk halaman publik. Hasilnya memang tidak dipakai
      // di cabang ini, yang dibutuhkan hanya efek samping refresh cookie
      // oleh getSession. getClaims membayar verifikasi JWT dari JWKS yang
      // hasilnya dibuang, jadi cabang publik tidak perlu membayarnya.
      // Kegagalan (mis. GoTrue sedang down) tidak boleh menjatuhkan
      // halaman; request berikutnya mencoba lagi.
      try {
        await supabase.auth.getSession();
      } catch {
        /* abaikan, halaman publik tetap tampil */
      }
    }
  } else if (
    process.env.NODE_ENV === "production" &&
    effectivePathname.startsWith("/portal") &&
    !isPortalLoginPath(effectivePathname)
  ) {
    // AUTH-11: tanpa env Supabase, guard sesi di atas tidak berjalan. Di
    // production portal wajib gagal tertutup, bukan meneruskan shell.
    const unavailable = new NextResponse("Backend autentikasi sedang tidak tersedia.", {
      status: 503,
    });
    return withCsp(unavailable);
  }

  return withCsp(response);
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - api (API routes)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - sw.js (service worker PWA)
     *
     * sw.js dikecualikan karena berkas itu milik service worker, bukan
     * halaman. Kalau ikut diteruskan di sini, tiap unduhan sw.js akan
     * triggering refresh sesi Supabase seperti halaman biasa. Itu murni
     * biaya sia-sia, dan yang lebih buruk: header CSP per permintaan yang
     * dipasang di sini akan ikut menempel pada skrip service worker,
     * padahal yang mengatur skrip itu adalah worker-src, bukan script-src.
     *
     * Aset publik statis dan metadata ikut dikecualikan dengan alasan
     * yang sama: ikon brand, foto produk lokal, logo pembayaran, robots,
     * sitemap, dan manifest bukan halaman, jadi refresh sesi dan nonce
     * per permintaan di proxy adalah biaya tanpa manfaat. Tradeoff-nya
     * aset kehilangan header CSP dan keamanan, sama seperti sw.js.
     */
    "/((?!api|_next/static|_next/image|favicon.ico|sw.js|robots.txt|sitemap.xml|manifest.webmanifest|brand/|products/|payments/).*)",
  ],
};
