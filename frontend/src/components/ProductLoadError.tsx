export function ProductLoadError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div role="alert" className="my-4 flex flex-wrap items-center gap-3 text-danger">
      {message}
      <button type="button" onClick={retry} className="rounded-lg border px-3 py-2 font-bold">다시 시도</button>
    </div>
  );
}
