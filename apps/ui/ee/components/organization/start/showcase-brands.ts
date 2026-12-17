import { RERUN_BRAND, type Brand } from '@rerun/contracts'
import { TESTIMONIALS } from '@rerun/cloud/testimonials'

// The customers Rerun already quotes, worn as the agencies and clients of the panel's pictures, each
// with its own logo and the colour of it.
const LOGO_COLORS: Record<string, string> = { edenio: '#A3D930', leadsfield: '#2F6B4F', vizion: '#E2E22A', passrel: '#3B6BF6' }

export type ShowcaseBrand = { id: string; brand: Brand; address: string }

const quoted: ShowcaseBrand[] = TESTIMONIALS.flatMap(testimonial =>
    testimonial.companyLogo
        ? [
              {
                  id: testimonial.id,
                  brand: { ...RERUN_BRAND, organizationId: `showcase-${testimonial.id}`, name: testimonial.company, color: LOGO_COLORS[testimonial.id] ?? null, iconUrl: testimonial.companyLogo, appUrl: `https://app.${testimonial.id}.com` },
                  address: `app.${testimonial.id}.com`,
              },
          ]
        : [],
)

// A build without quotes shows Rerun's own name: it never shows this panel anyway.
export const SHOWCASE_BRANDS: ShowcaseBrand[] = quoted.length > 0 ? quoted : [{ id: 'rerun', brand: RERUN_BRAND, address: 'app.rerun.build' }]

// The agency the devices and the price wear: the one that already resells under its own brand.
export const HOUSE_BRAND = SHOWCASE_BRANDS.find(({ id }) => id === 'vizion') ?? SHOWCASE_BRANDS[0]!
