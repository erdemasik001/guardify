import { ImageResponse } from "next/og";

export const alt = "Guardify: limits control how much, Guardify also controls where";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Preview image for shared links. */
export default function OpengraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        padding: 90,
        backgroundColor: "#f6f7ff",
        backgroundImage:
          "radial-gradient(circle at 92% 4%, #ff9d70 0%, rgba(255,157,112,0) 34%), radial-gradient(circle at 74% 30%, #e85bcb 0%, rgba(232,91,203,0) 36%), radial-gradient(circle at 96% 78%, #6a5bff 0%, rgba(106,91,255,0) 46%)",
        color: "#22232e",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 28, fontSize: 60 }}>
        <svg width="96" height="96" viewBox="0 0 32 32">
          <rect width="32" height="32" rx="9" fill="#22232e" />
          <path
            d="M16 5.5c2.6 2.2 5.6 3.4 9 3.5v7c0 5.2-3.5 9-9 11-5.5-2-9-5.8-9-11V9c3.4-.1 6.4-1.3 9-3.5Z"
            fill="#ffffff"
          />
          <path
            d="m11.8 16.2 3 3 5.6-6"
            fill="none"
            stroke="#22232e"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        Guardify
      </div>
      <div style={{ display: "flex", flexDirection: "column", marginTop: 50, fontSize: 64, lineHeight: 1.25 }}>
        <div style={{ display: "flex" }}>Limits control how much.</div>
        <div style={{ display: "flex", color: "#22232e" }}>Guardify also controls where.</div>
      </div>
      <div style={{ display: "flex", marginTop: 44, fontSize: 32, color: "#4c4e60" }}>
        A wallet for AI agents · Base Sepolia
      </div>
    </div>,
    size,
  );
}
