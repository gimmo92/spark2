import { redirect } from "next/navigation";

// Chiedi all'AI is the dashboard's home: old links to /dashboard/ask land there
export default function AskRedirect() {
  redirect("/dashboard");
}
