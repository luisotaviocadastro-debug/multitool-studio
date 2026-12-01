import { Download, WifiOff, X } from 'lucide-react';
import { useState } from 'react';
import { useOnlineStatus, usePWAInstall } from '../client/usePWA';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-2 rounded-lg border border-[#4F7CFF]/40 bg-[#4F7CFF]/15 px-3 py-2 text-xs font-medium text-[#AFC4FF] transition-colors hover:bg-[#4F7CFF]/25 hover:text-white whitespace-nowrap shrink-0"
      >
        <Download className="h-3.5 w-3.5" />
        Instalar como App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-2 rounded-lg border border-white/[0.1] bg-[#161A22] px-3 py-1.5 text-xs font-medium text-[#CBD2E0] hover:text-white whitespace-nowrap shrink-0"
        >
          Instalar no iOS
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
            <div className="w-full max-w-sm rounded-xl border border-white/[0.1] bg-[#12151C] p-6">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-semibold text-[#EDF0F7]">
                  Instalar no iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="text-[#8A93A6] hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-[#949CAE]">
                1. Toque em <strong>Compartilhar</strong> na barra do Safari.
                <br />
                2. Role até <strong>Adicionar à Tela de Início</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-lg bg-[#4F7CFF] py-2 text-xs font-medium text-white hover:bg-[#3F6DF5]"
              >
                Fechar
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400">
      <WifiOff className="h-3.5 w-3.5" />
      <span>Modo Offline</span>
    </div>
  );
}
