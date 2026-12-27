export function register() {
  if (process.env.NODE_ENV !== "development" || process.env.NEXT_RUNTIME !== "nodejs") return;

  const segment = encodeURIComponent(process.env.ADMIN_URL_SEGMENT || "zxcvbnm123");
  const port = process.env.PORT || "3000";
  console.info(`- Admin panel:   http://localhost:${port}/secured/${segment}/admin`);
}
