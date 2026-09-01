export function ErrorBanner({ message }: { message: string }) {
  return <p className="rounded-lg bg-red-50 px-3.5 py-2.5 text-sm text-red-600">{message}</p>;
}
