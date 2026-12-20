package my.id.atcell;

import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;

import com.google.androidbrowserhelper.trusted.LauncherActivity;

/**
 * Activity yang muncul di layar utama At Cell.
 *
 * Namanya tidak sama dengan LauncherActivity milik library, dan itu
 * disengaja. Kalau kelas lokal memakai nama yang sama persis dengan kelas
 * yang diimpor, javac menolaknya sebagai deklarasi ganda, dan satu-satunya
 * cara mengatasinya harus menghapus import lalu menulis nama lengkap di
 * baris extends. Nama sendiri lebih enak dibaca dan tidak bergantung pada
 * bentuk internal library.
 *
 * Kelas induknya tetap yang membaca metadata TWA dari AndroidManifest.xml:
 * URL awal, warna status bar, strategi fallback, dan handler protokol.
 *
 * Satu-satunya tambahan di sini adalah penguncian orientasi. Nilai portrait
 * diambil dari resValue orientation yang sama dengan manifest web, jadi app
 * dan PWA bertingkah sama.
 */
public class AtCellLauncherActivity extends LauncherActivity {

    private static final int SCREEN_ORIENTATION_PORTRAIT = 1;

    /**
     * Library memakai data URI dari intent apa adanya bila berskema https:
     * di androidbrowserhelper 2.7.3, getLaunchingUrl hanya memeriksa
     * scheme lalu mengembalikan intent data tanpa membandingkan host
     * dengan origin TWA. Karena activity ini exported=true, app lain bisa
     * mengirim explicit intent berdata https://host-asing dan membukanya
     * lewat Chrome dari ikon aplikasi. Batasi intent data ke host yang
     * sama dengan hostName TWA; selain itu kembalikan null supaya library
     * memakai launch URL bawaan. Shortcut internal dan app-link terverifikasi
     * memakai host yang sama sehingga tetap berfungsi.
     */
    @Override
    protected Uri getUrlForIntent(Intent intent) {
        Uri data = super.getUrlForIntent(intent);
        if (data == null) {
            return null;
        }
        String hostHarapan = getString(R.string.hostName);
        boolean cocok =
            "https".equals(data.getScheme())
                && hostHarapan != null
                && hostHarapan.equalsIgnoreCase(data.getHost());
        return cocok ? data : null;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Di Android 8.0 ke bawah, mengunci orientasi pada activity dengan
        // latar transparan membuat app crash. Lihat
        // https://github.com/GoogleChromeLabs/bubblewrap/issues/496
        if (Build.VERSION.SDK_INT > Build.VERSION_CODES.O) {
            setRequestedOrientation(SCREEN_ORIENTATION_PORTRAIT);
        } else {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        }
    }
}
