import "./style.css";
import { headers } from "next/headers";
export const metadata = {
  title: "Rainbow Chemicals | Shipment Operations",
  description: "Export and import shipment management",
  icons: { icon: "/rainbow-chemicals.png" },
};
export default async function Layout({ children }) {
  await headers();
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
