import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/**
 * The 3D Virtual Office is now the sole root interface at `/`.
 */
export default function AIWorkforceRedirectPage() {
  redirect("/");
}
