"use client";

import dynamic from "next/dynamic";

/*
 * Pemuatan tertunda untuk bilah peran demo.
 *
 * Wrapper client kecil ini yang ikut ke chunk root. Modul bilah demo
 * sendiri dimuat dinamis dengan ssr false, jadi chunk-nya terpisah dan
 * hanya dimuat saat mode demo benar-benar merendernya. Di mode live
 * root-shell tidak merender komponen ini sama sekali, sehingga chunk
 * demo tidak pernah diminta pengunjung produksi. Pola yang sama dengan
 * reviews-section-lazy.tsx.
 */
const DemoRoleBarInner = dynamic(
  () => import("@/components/demo-role-bar").then((m) => m.DemoRoleBar),
  { ssr: false }
);

export function DemoRoleBarLazy() {
  return <DemoRoleBarInner />;
}
