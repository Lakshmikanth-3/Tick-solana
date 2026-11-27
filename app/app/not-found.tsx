import Link from "next/link";
import { Brand } from "@/components/Brand";

export default function NotFound() {
  return (
    <>
      <header className="site-header wrap"><Brand /></header>
      <main id="main-content" className="closing-section wrap">
        <span className="eyebrow">404</span>
        <h1 className="mt-7 text-5xl tracking-tight">Page not found.</h1>
        <p className="my-8 text-fg-dim">The page isn’t here. A new window opens every thirty seconds.</p>
        <Link href="/trade" className="button-acid">Open the terminal <span aria-hidden="true">↗</span></Link>
      </main>
    </>
  );
}
