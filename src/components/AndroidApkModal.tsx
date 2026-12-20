import React, { useState } from 'react';
import { Check, Copy, Download, Smartphone, X } from 'lucide-react';
import type { Lang } from '../types/game';

interface AndroidApkModalProps {
  lang: Lang;
  isInstallable: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  onInstallPwa: () => Promise<boolean>;
  onClose: () => void;
}

const APK_BUILD_COMMANDS = `npm install --legacy-peer-deps
npm run build
npm install --legacy-peer-deps @capacitor/core@7 @capacitor/cli@7 @capacitor/android@7
npx cap add android
npx cap sync android
cd android && ./gradlew assembleDebug`;

const TWA_BUILD_COMMANDS = `npm i -g @bubblewrap/cli
bubblewrap init --manifest https://<YOUR_DOMAIN>/manifest.webmanifest
bubblewrap build`;

export const AndroidApkModal: React.FC<AndroidApkModalProps> = ({
  lang,
  isInstallable,
  isInstalled,
  isIOS,
  onInstallPwa,
  onClose,
}) => {
  const [copiedKey, setCopiedKey] = useState<'cap' | 'twa' | null>(null);
  const en = lang === 'en';

  const handleCopy = (key: 'cap' | 'twa', text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 2000);
  };

  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/78 p-4">
      <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto custom-scroll rounded-2xl border border-white/15 bg-[#0c1220] text-slate-100 p-5 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center text-emerald-400">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold font-display text-white">
                {en ? 'INSTALL ANDROID APP & BUILD APK' : 'CÀI ĐẶT ANDROID & BUILD APK'}
              </h2>
              <p className="text-xs text-slate-400">
                {en
                  ? 'Run fullscreen offline or compile a standalone Android .apk'
                  : 'Chạy toàn màn hình offline hoặc đóng gói file .apk Android'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 cursor-pointer"
            aria-label={en ? 'Close' : 'Đóng'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Option 1: Direct Install PWA on Android */}
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/35 p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-emerald-300">
              {en
                ? 'Option 1 · Direct Android Install (No PC needed)'
                : 'Cách 1 · Cài trực tiếp lên Android (Không cần máy tính)'}
            </span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            {en
              ? 'Full Service Worker + fullscreen Web App Manifest enabled. Once installed to your home screen, RACE NOW 3D launches fullscreen offline without internet.'
              : 'Game đã tích hợp Service Worker + Manifest toàn màn hình. Sau khi cài, bạn có thể mở ngoài màn hình chính Android và chơi offline không cần mạng.'}
          </p>
          {isInstalled ? (
            <div className="text-xs font-semibold text-emerald-300">
              {en ? 'Already running in fullscreen installed mode.' : 'Ứng dụng đã được cài đặt ở chế độ toàn màn hình.'}
            </div>
          ) : isInstallable ? (
            <button
              onClick={() => void onInstallPwa()}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
            >
              <Download className="w-4 h-4" />
              {en ? 'Install on Device Now' : 'Cài đặt ngay lên thiết bị'}
            </button>
          ) : isIOS ? (
            <div className="text-xs text-amber-200 bg-black/35 rounded-lg p-2.5">
              {en
                ? 'On iPhone/iPad Safari: Tap Share → Add to Home Screen.'
                : 'Trên iPhone/iPad: Mở bằng Safari → Bấm nút Chia sẻ (Share) → Chọn Thêm vào MH chính.'}
            </div>
          ) : (
            <div className="text-xs text-slate-300 bg-black/35 rounded-lg p-2.5">
              {en
                ? 'On Android Chrome: Tap browser menu (⋮) → Install app / Add to Home screen.'
                : 'Trên Android Chrome: Mở menu góc phải (⋮) → Chọn Cài đặt ứng dụng / Thêm vào màn hình chính.'}
            </div>
          )}
        </div>

        {/* Option 2: Compile real .apk with GitHub Actions / Capacitor / Bubblewrap */}
        <div className="rounded-xl border border-white/12 bg-[#111829] p-4 space-y-3">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-sky-400">
              {en
                ? 'Option 2 · Auto-Build .APK (GitHub Actions / Capacitor)'
                : 'Cách 2 · Build file .APK (GitHub Actions tự động / Capacitor)'}
            </span>
            <p className="text-xs text-slate-400 mt-1">
              {en
                ? 'This web container does not include Java JDK / Android SDK to compile binary .apk files locally. Both capacitor.config.json and a GitHub Actions workflow (.github/workflows/build-android-apk.yml) are ready — push to GitHub to download app-debug.apk from Actions, or build locally with:'
                : 'Môi trường web này không cài sẵn Java JDK & Android SDK nên không thể biên dịch trực tiếp ra file .apk tại đây. Tuy nhiên capacitor.config.json và GitHub Actions workflow (.github/workflows/build-android-apk.yml) đã được tạo sẵn: chỉ cần đồng bộ lên GitHub là tab Actions tự build file app-debug.apk để tải về, hoặc chạy trên máy tính:'}
            </p>
          </div>

          <div className="relative">
            <pre className="rounded-lg bg-black/60 border border-white/10 p-3 text-[11px] font-mono text-emerald-300 overflow-x-auto">
              {APK_BUILD_COMMANDS}
            </pre>
            <button
              onClick={() => handleCopy('cap', APK_BUILD_COMMANDS)}
              className="absolute top-2 right-2 flex items-center gap-1 px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-[10px] text-white cursor-pointer"
            >
              {copiedKey === 'cap' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              {copiedKey === 'cap' ? (en ? 'Copied' : 'Đã chép') : en ? 'Copy' : 'Chép'}
            </button>
          </div>

          <div className="text-[11px] text-slate-400">
            {en
              ? 'Or package a Play-ready TWA APK from your published URL with Bubblewrap:'
              : 'Hoặc đóng gói APK nhanh từ bản web đã publish qua Bubblewrap TWA:'}
          </div>
          <div className="relative">
            <pre className="rounded-lg bg-black/60 border border-white/10 p-2.5 text-[11px] font-mono text-sky-300 overflow-x-auto">
              {TWA_BUILD_COMMANDS}
            </pre>
            <button
              onClick={() => handleCopy('twa', TWA_BUILD_COMMANDS)}
              className="absolute top-2 right-2 flex items-center gap-1 px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-[10px] text-white cursor-pointer"
            >
              {copiedKey === 'twa' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              {copiedKey === 'twa' ? (en ? 'Copied' : 'Đã chép') : en ? 'Copy' : 'Chép'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
