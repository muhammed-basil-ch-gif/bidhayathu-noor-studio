import StudioDashboard from "@/components/StudioDashboard";
import { getBrandConfig } from "@/config/brand";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const brand = getBrandConfig();

  return (
    <StudioDashboard
      initialBrand={{
        brandName: brand.brandName,
        brandNiche: brand.nicheDescription,
        defaultAdsCity: brand.defaultAdsCity,
        defaultAdsKeyword: brand.defaultAdsKeyword,
      }}
    />
  );
}
