import { useUi } from '../../store/uiStore';

const KIND = {
  info: 'bg-panel2 text-fg',
  success: 'bg-up/90 text-white',
  error: 'bg-down/90 text-white',
  alert: 'bg-yellow-500 text-black',
};

export function Toasts() {
  const toasts = useUi((s) => s.toasts);
  const dismiss = useUi((s) => s.dismiss);
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+8px)] z-50 flex flex-col items-center gap-2 px-3 lg:top-auto lg:bottom-12 lg:items-end lg:px-5">
      {toasts.map((t) => (
        <button
          key={t.id}
          onClick={() => dismiss(t.id)}
          className={`pointer-events-auto max-w-md rounded-xl px-4 py-3 text-left text-sm font-medium shadow-xl ${KIND[t.kind]}`}
        >
          {t.text}
        </button>
      ))}
    </div>
  );
}
