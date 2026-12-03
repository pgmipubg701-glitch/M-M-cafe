import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download, QrCode, X } from 'lucide-react';

interface QrGeneratorModalProps {
  open: boolean;
  initialTable?: number;
  onClose: () => void;
}

export function QrGeneratorModal({ open, initialTable = 1, onClose }: QrGeneratorModalProps) {
  const [tableNumber, setTableNumber] = useState(initialTable);
  const [dataUrl, setDataUrl] = useState<string>('');
  const [error, setError] = useState<string>('');

  useEffect(() => {
    setTableNumber(initialTable);
  }, [initialTable]);

  const targetUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?table=${tableNumber}`
      : `https://mmrestrocafe.com/?table=${tableNumber}`;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    QRCode.toDataURL(targetUrl, {
      width: 560,
      margin: 2,
      color: {
        dark: '#26342E',
        light: '#FBFAF7',
      },
    })
      .then((url) => {
        if (!cancelled) {
          setDataUrl(url);
          setError('');
        }
      })
      .catch(() => {
        if (!cancelled) setError('Could not render QR PNG.');
      });
    return () => {
      cancelled = true;
    };
  }, [open, targetUrl]);

  if (!open) return null;

  const handleDownload = () => {
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `mm-restro-cafe-table-${tableNumber}-qr.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#26342E]/40 p-4 backdrop-blur-[2px]">
      <div className="bistro-card w-full max-w-md bg-[#FBFAF7] p-6">
        <div className="flex items-start justify-between gap-4 border-b border-[#E7E5DF] pb-4">
          <div>
            <p className="bistro-eyebrow">Table Tent Print Asset</p>
            <h3 className="mt-1 font-display text-2xl font-semibold text-[#26342E]">
              Table QR Generator
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-2 text-[#718078] transition-colors hover:bg-[#F5F3EC] hover:text-[#26342E]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5">
          <label className="bistro-eyebrow block">Select Table (1–12)</label>
          <div className="mt-2 grid grid-cols-4 gap-1.5 sm:grid-cols-6">
            {Array.from({ length: 12 }, (_, idx) => idx + 1).map((num) => (
              <button
                key={num}
                type="button"
                onClick={() => setTableNumber(num)}
                className={`rounded-[10px] border py-2 text-xs font-semibold tabular-nums transition-colors ${
                  tableNumber === num
                    ? 'border-[#47725E] bg-[#47725E] text-[#FFFFFF]'
                    : 'border-[#E7E5DF] bg-[#FFFFFF] text-[#26342E] hover:bg-[#E8F0EB]'
                }`}
              >
                T{num}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 flex flex-col items-center rounded-[16px] border border-[#E7E5DF] bg-[#FFFFFF] p-5">
          {error ? (
            <p className="py-12 text-sm text-[#B43F3B]">{error}</p>
          ) : dataUrl ? (
            <img
              src={dataUrl}
              alt={`QR Code for Table ${tableNumber}`}
              className="w-full h-auto max-w-[208px] object-cover rounded-[12px] border border-[#E7E5DF]"
            />
          ) : (
            <div className="flex h-52 w-52 items-center justify-center text-[#718078]">
              <QrCode className="h-10 w-10" />
            </div>
          )}
          <p className="mt-3 text-center font-display text-lg font-semibold text-[#26342E]">
            M&amp;M Restro Cafe · Table {tableNumber}
          </p>
          <p className="mt-1 max-w-full truncate text-xs text-[#718078]">{targetUrl}</p>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-[#E7E5DF] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#26342E] hover:bg-[#F5F3EC]"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={!dataUrl}
            className="inline-flex items-center gap-2 rounded-full bg-[#47725E] px-5 py-2 text-xs font-semibold text-[#FFFFFF] transition-colors hover:bg-[#345646] disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Download PNG
          </button>
        </div>
      </div>
    </div>
  );
}
