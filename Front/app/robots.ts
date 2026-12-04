import type { MetadataRoute } from 'next'
import { SITE } from '@/shared/lib/seo'
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', allow: '/', disallow: ['/cabinet', '/manage', '/admin/', '/api/'] }, sitemap: `${SITE}/sitemap.xml` }
}
