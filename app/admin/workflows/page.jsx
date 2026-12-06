import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import Workspace from "../../workspace";
import { identity } from "../../../lib/access.mjs";

export default async function WorkflowsPage() {
  const cookieStore = await cookies();
  const user = await identity({ cookies: cookieStore }).catch((error) => {
    if (error.status === 401) return null;
    throw error;
  });
  if (user?.role !== "Admin") redirect("/");
  return <Workspace initialPage="Workflow configuration" />;
}
