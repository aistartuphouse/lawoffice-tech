import Link from "next/link";

export default function NotFound() {
  return (
    <main className="lot-scope er-page">
      <h1>We can&apos;t find that page</h1>
      <p>The address may have changed.</p>
      <div>
        <Link href="/portal" className="lot-btn lot-btn-primary at-btn">
          Go to My Dashboard
        </Link>
        <Link href="/" className="lot-btn lot-btn-ghost at-btn">
          Home Page
        </Link>
      </div>
    </main>
  );
}
