import type { UserRole } from "@/types";

export function defaultPortalPath(role: UserRole): string {
  if (role === "admin") return "/portal/dashboard";
  if (role === "sales") return "/portal/pos";
  if (role === "technician") return "/portal/service";
  return "/portal/account";
}

export function isAuthSessionMissingError(
  error: { name?: string } | null | undefined
): boolean {
  return !error || error.name === "AuthSessionMissingError";
}

export function isPortalLoginPath(pathname: string): boolean {
  return (
    pathname === "/id/login" ||
    pathname.startsWith("/id/login/") ||
    pathname === "/en/login" ||
    pathname.startsWith("/en/login/") ||
    pathname === "/portal/login" ||
    pathname.startsWith("/portal/login/")
  );
}

/**
 * Normalisasi pathname untuk keputusan guard di proxy.
 *
 * Router Next mencocokkan segmen statis SETELAH decode persen, sedangkan
 * `request.nextUrl.pathname` mempertahankan bentuk ter-encode. Tanpa
 * normalisasi ini, /%70ortal/dashboard lolos dari cek prefix mentah
 * "/portal" di proxy lalu dilayani router sebagai rute portal. Setiap
 * segmen di-decode (termasuk %2f dan %5c menjadi pemisah), segmen kosong
 * dan "." dibuang, ".." menyelesaikan segmen sebelumnya tanpa pernah naik
 * melewati root. Segmen dengan escape persen rusak dibiarkan apa adanya:
 * router juga tidak akan mencocokkannya sebagai segmen statis, jadi guard
 * tetap gagal ke sisi yang aman.
 */
export function normalizePathname(pathname: string): string {
  const hasil: string[] = [];
  for (const segmenMentah of pathname.split("/")) {
    let segmen = segmenMentah;
    try {
      segmen = decodeURIComponent(segmenMentah);
    } catch {
      /* escape rusak: pertahankan bentuk mentah */
    }
    for (const sub of segmen.replaceAll("\\", "/").split("/")) {
      if (sub === "" || sub === ".") continue;
      if (sub === "..") {
        hasil.pop();
        continue;
      }
      hasil.push(sub);
    }
  }
  return `/${hasil.join("/")}`;
}
/**
 * Normalisasi path internal setelah proxy menerima subdomain login.
 * Browser tetap melihat URL bersih, tetapi guard harus memakai path portal
 * yang benar-benar dilayani Next.js.
 */
export function resolveEffectivePortalPath(
  pathname: string,
  isLoginSubdomain: boolean
): string {
  if (!isLoginSubdomain) return pathname;
  if (pathname === "/" || pathname === "") return "/id/login";
  if (isPortalLoginPath(pathname)) {
    return pathname.startsWith("/portal/login") ? "/id/login" : pathname;
  }
  if (/^\/(id|en)(?:\/|$)/.test(pathname)) return pathname;
  return pathname.startsWith("/portal") ? pathname : `/portal${pathname}`;
}

function isPortalSection(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function canAccessPortalPath(pathname: string, role: UserRole): boolean {
  if (isPortalSection(pathname, "/portal/account")) return true;
  if (isPortalSection(pathname, "/portal/listing")) {
    // Etalase & Harga: memperbarui harga acuan dan foto model katalog,
    // termasuk model yang belum menerima unit.
    return role === "admin" || role === "sales";
  }
  if (
    isPortalSection(pathname, "/portal/dashboard") ||
    isPortalSection(pathname, "/portal/products") ||
    isPortalSection(pathname, "/portal/settings") ||
    isPortalSection(pathname, "/portal/staff") ||
    isPortalSection(pathname, "/portal/reports")
  ) {
    return role === "admin";
  }
  if (
    isPortalSection(pathname, "/portal/pos") ||
    isPortalSection(pathname, "/portal/inventory") ||
    isPortalSection(pathname, "/portal/customers")
  ) {
    return role === "admin" || role === "sales";
  }
  if (isPortalSection(pathname, "/portal/service")) {
    return role === "admin" || role === "sales" || role === "technician";
  }
  return role === "admin";
}
