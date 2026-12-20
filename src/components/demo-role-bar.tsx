"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useStore } from "@/context/store-context";
import { UserRole } from "@/types";
import {
  ShieldCheck,
  ShoppingBag,
  Wrench,
  User,
  Globe,
  RotateCcw,
  ExternalLink,
  type LucideIcon,
} from "lucide-react";

type DemoRole = {
  role: UserRole;
  label: string;
  icon: LucideIcon;
  defaultPath: string;
};

const ROLES: DemoRole[] = [
  {
    role: "admin",
    label: "Admin / Owner",
    icon: ShieldCheck,
    defaultPath: "/portal/dashboard",
  },
  {
    role: "sales",
    label: "Sales Kasir",
    icon: ShoppingBag,
    defaultPath: "/portal/pos",
  },
  {
    role: "technician",
    label: "Teknisi",
    icon: Wrench,
    defaultPath: "/portal/service",
  },
  {
    role: "customer",
    label: "Pelanggan",
    icon: User,
    defaultPath: "/portal/account",
  },
];

export function DemoRoleBar() {
  const { currentRole, switchRole, resetToInitialData, isLiveBackend } = useStore();
  const pathname = usePathname();
  const router = useRouter();

  const handleSwitchRole = (role: UserRole, defaultPath: string) => {
    switchRole(role);
    if (!pathname.startsWith(defaultPath)) {
      router.push(defaultPath);
    }
  };

  if (isLiveBackend) return null;

  const isPublicPath = pathname.startsWith("/id") || pathname.startsWith("/en");
  const isPortalPath = pathname.startsWith("/portal");
  const portalPath = ROLES.find((item) => item.role === currentRole)?.defaultPath ?? "/portal/dashboard";

  return (
    // Seluruh bilah demo disembunyikan di HP (reset pun hanya dari drawer
    // portal di mobile); mulai sm tampil persis seperti sebelumnya.
    <header className="relative z-50 hidden w-full border-b border-line bg-card/95 text-ink backdrop-blur sm:block">
      <div className="no-scrollbar mx-auto flex h-12 max-w-[1600px] items-center gap-2 overflow-x-auto px-3 sm:px-4 lg:px-6">
        <div className="flex shrink-0 items-center gap-2 pr-1">
          <Image
            src="/brand/logo-icon.svg"
            alt=""
            width={28}
            height={28}
            className="h-7 w-7"
            unoptimized
          />
          <span className="hidden text-xs font-extrabold sm:inline">At Cell</span>
          <span className="hidden text-xs text-muted lg:inline">Mode demo</span>
        </div>

        {/* Strip pemilih peran disembunyikan di HP: ikon tanpa teksnya
            ambigu dan memakan tinggi chrome atas. Di portal peran tetap
            bisa diganti dari drawer hamburger ("Ganti peran demo" di
            sidebar), jadi strip ini hanya tampil mulai sm. */}
        <div
          className="hidden shrink-0 items-center gap-0.5 rounded-lg border border-line bg-paper p-0.5 sm:flex"
          aria-label="Pilih peran demo"
        >
          {ROLES.map((item) => {
            const Icon = item.icon;
            const isActive = currentRole === item.role;
            return (
              <button
                key={item.role}
                type="button"
                onClick={() => handleSwitchRole(item.role, item.defaultPath)}
                aria-label={item.label}
                aria-pressed={isActive}
                title={item.label}
                className={`flex h-9 items-center gap-1.5 rounded-md px-2 text-xs font-bold transition-colors ${
                  isActive
                    ? "bg-accent text-white"
                    : "text-muted hover:bg-card hover:text-ink"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tautan Web Publik/Portal Tim disembunyikan di HP: keduanya
            ikon-saja tanpa label terlihat di lebar mobile, dan jalan ke
            keduanya sudah ada di drawer/sidebar. Mulai sm tampil seperti
            sebelumnya. */}
        <div className="ml-auto flex shrink-0 items-center gap-1.5 pl-1">
          <Link
            href="/id"
            aria-label="Web Publik"
            title="Web Publik"
            className={`hidden h-11 items-center gap-1.5 rounded-lg px-2 text-xs font-bold transition-colors sm:flex sm:h-9 ${
              isPublicPath
                ? "bg-accent-soft text-accent-deep"
                : "text-muted hover:bg-paper hover:text-ink"
            }`}
          >
            <Globe className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden md:inline">Web Publik</span>
          </Link>

          <Link
            href={portalPath}
            aria-label="Portal Tim"
            title="Portal Tim"
            className={`hidden h-11 items-center gap-1.5 rounded-lg px-2 text-xs font-bold transition-colors sm:flex sm:h-9 ${
              isPortalPath
                ? "bg-accent-soft text-accent-deep"
                : "text-muted hover:bg-paper hover:text-ink"
            }`}
          >
            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden md:inline">Portal Tim</span>
          </Link>

          <button
            type="button"
            onClick={async () => {
              if (!confirm("Reset seluruh data ke kondisi awal demo?")) return;
              // Modul demo dimuat dinamis, jadi reset bisa belum selesai saat
              // reload dipanggil; menunggu di sini mencegah reset terpotong
              // di tengah jalan dan data lama muncul kembali.
              await resetToInitialData();
              window.location.reload();
            }}
            aria-label="Reset ke data awal"
            title="Reset ke data awal"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-muted transition-colors hover:bg-bad-bg hover:text-bad sm:h-9 sm:w-9"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}
