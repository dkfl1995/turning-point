import Link from "next/link";

export default function NotFound() {
  return (
    <div className="space-y-4 py-16 text-center">
      <p className="font-display text-5xl">Lost in time.</p>
      <p className="text-muted">This story doesn&apos;t exist, or it belongs to someone else.</p>
      <Link href="/" className="inline-block text-sm font-semibold text-accent hover:underline">
        Start a new story →
      </Link>
    </div>
  );
}
