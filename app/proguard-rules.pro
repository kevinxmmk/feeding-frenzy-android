# ProGuard rules untuk Feeding Frenzy.
# Aplikasi ini tidak memakai minify (minifyEnabled false), jadi isinya
# hanya aturan penjaga standar.

-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
