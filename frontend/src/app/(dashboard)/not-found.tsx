import Link from "next/link";

export default function NotFound() {
  return (
    <div className="panel">
      This page doesn’t exist. <Link href="/">Return to overview</Link>
    </div>
  );
}
