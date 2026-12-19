import { useEffect, useState } from 'react';
import { Check, Copy, Download, QrCode, X } from 'lucide-react';
import { toastSuccess } from '../utils/sweetAlert';

export function QRCodeModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const shareUrl = typeof window !== 'undefined' ? window.location.origin : '';

  useEffect(() => {
    if (!open || !shareUrl) return;
    import('qrcode')
      .then((QRCode) =>
        QRCode.toDataURL(shareUrl, {
          width: 512,
          margin: 2,
          color: {
            dark: '#070D0A',
            light: '#F4FAF6',
          },
        })
      )
      .then(setDataUrl)
      .catch(() => setDataUrl(''));
  }, [open, shareUrl]);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      toastSuccess('Live URL copied!');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#0E1813] p-5 shadow-2xl animate-fade-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <QrCode className="h-5 w-5 text-emerald-400" />
            <h3 className="font-display text-lg font-bold text-white">
              KN Box Cricket QR
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-white"
            aria-label="Close QR modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mt-1.5 text-xs text-slate-400">
          Print or share this QR at the turf—players and spectators can scan to book a slot or follow tournament scores with zero login.
        </p>

        <div className="mt-4 flex flex-col items-center rounded-xl bg-[#F4FAF6] p-4">
          {dataUrl ? (
            <img
              src={dataUrl}
              alt="KN Box Cricket QR Code"
              className="h-52 w-52 rounded-lg"
            />
          ) : (
            <div className="flex h-52 w-52 items-center justify-center text-xs text-slate-700">
              Generating QR...
            </div>
          )}
          <span className="mt-2 font-display text-xs font-bold tracking-wider text-emerald-900 uppercase">
            KN Box Cricket
          </span>
        </div>

        <div className="mt-3 flex items-center gap-2 rounded-xl border border-white/10 bg-[#070D0A] px-3 py-2">
          <span className="truncate font-mono text-xs text-slate-300 flex-1">
            {shareUrl}
          </span>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/15"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>

        {dataUrl && (
          <a
            href={dataUrl}
            download="kn-box-cricket-qr.png"
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-black tap-feedback hover:bg-emerald-400"
          >
            <Download className="h-4 w-4" />
            Download QR Poster PNG
          </a>
        )}
      </div>
    </div>
  );
}
