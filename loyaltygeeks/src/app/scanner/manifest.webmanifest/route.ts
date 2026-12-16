/** Lets staff add the scanner to their phone's home screen as its own app. */
export function GET() {
  const base = process.env.BASE_PATH ?? "";
  return Response.json(
    {
      name: "LoyaltyGeeks Scanner",
      short_name: "Scanner",
      start_url: `${base}/scanner`,
      scope: `${base}/scanner`,
      display: "standalone",
      background_color: "#020617",
      theme_color: "#1e1b4b",
      icons: [{ src: `${base}/wallet/program-logo.png`, sizes: "any", type: "image/png" }],
    },
    { headers: { "content-type": "application/manifest+json" } },
  );
}
