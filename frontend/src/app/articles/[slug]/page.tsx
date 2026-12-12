import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArticleCatalogCta } from "@/components/articles/ArticleCatalogCta";
import { ArticleReadingPage } from "@/components/articles/ArticleReadingPage";
import { ArticleSimilarSection } from "@/components/articles/ArticleSimilarSection";
import { articleCardDataFrom } from "@/components/articles/ArticleCard";
import {
  parsedBodyFromSections,
  readingTimeFromSections,
} from "@/lib/articleContent";
import { articleCategoryLabel, articlesHref } from "@/lib/articleFilters";
import {
  articleSections,
  articleTakeaway,
  fetchPublicArticleBySlug,
  fetchPublicArticlesList,
  getSimilarArticles,
} from "@/lib/publicArticles";
import {
  articleCanonicalUrl,
  buildArticleDocumentTitle,
  buildArticleJsonLd,
  buildArticleMetaDescription,
} from "@/lib/articleSeo";
import { JsonLd } from "@/components/seo/JsonLd";
import { buildPageMetadata } from "@/lib/seo/site";

interface ArticlePageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: ArticlePageProps): Promise<Metadata> {
  const { slug } = await params;
  const article = await fetchPublicArticleBySlug(slug);
  // notFound() here too: a real 404 page instead of Next's empty error shell.
  if (!article) notFound();

  return buildPageMetadata({
    title: buildArticleDocumentTitle(article),
    description: buildArticleMetaDescription(article),
    path: `/articles/${article.slug.trim()}`,
    type: "article",
    image: article.coverImage ? { url: article.coverImage, alt: article.title } : undefined,
    publishedTime: article.publishedAt || undefined,
    modifiedTime: article.updatedAt || undefined,
  });
}

export default async function ArticlePage({ params }: ArticlePageProps) {
  const { slug } = await params;
  const [article, allArticles] = await Promise.all([
    fetchPublicArticleBySlug(slug),
    fetchPublicArticlesList(),
  ]);
  if (!article) {
    notFound();
  }

  const sections = articleSections(article);
  const takeaway = articleTakeaway(article);

  const similar = getSimilarArticles(
    article.slug,
    allArticles,
    3,
    article.category,
  ).map(articleCardDataFrom);

  return (
    <>
      <JsonLd data={buildArticleJsonLd(article)} />
      <ArticleReadingPage
        breadcrumbs={[
          { label: "Главная", href: "/" },
          { label: "Статьи", href: "/articles" },
          { label: article.title },
        ]}
        eyebrow={articleCategoryLabel(article.category)}
        eyebrowHref={articlesHref({ category: article.category, page: 1 })}
        title={article.title}
        publishedAt={article.publishedAt}
        minutes={readingTimeFromSections(sections, takeaway)}
        coverImage={article.coverImage}
        parsed={parsedBodyFromSections(sections, takeaway)}
        shareUrl={articleCanonicalUrl(article.slug)}
        cta={<ArticleCatalogCta />}
        after={<ArticleSimilarSection articles={similar} />}
      />
    </>
  );
}
