import { redirect } from "next/navigation";
import { DEFAULT_PATH } from "@/lib/redirect";

export default function HomePage() {
  redirect(DEFAULT_PATH);
}
