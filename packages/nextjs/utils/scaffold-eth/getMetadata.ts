import type { Metadata } from "next";

const productionHost = (
  process.env.NEXT_PUBLIC_PRODUCTION_URL?.trim() || process.env.VERCEL_PROJECT_PRODUCTION_URL
)?.replace(/^https?:\/\//i, "");
const baseUrl = productionHost ? `https://${productionHost}` : `http://localhost:${process.env.PORT || 3000}`;
const titleTemplate = "%s | Guardify";

// The icon and the preview image come from app/icon.svg and app/opengraph-image.tsx.
export const getMetadata = ({ title, description }: { title: string; description: string }): Metadata => {
  return {
    metadataBase: new URL(baseUrl),
    title: {
      default: title,
      template: titleTemplate,
    },
    description: description,
    openGraph: {
      title: {
        default: title,
        template: titleTemplate,
      },
      description: description,
    },
    twitter: {
      card: "summary_large_image",
      title: {
        default: title,
        template: titleTemplate,
      },
      description: description,
    },
  };
};
