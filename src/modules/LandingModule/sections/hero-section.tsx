"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/config/use-language";

const heroImages = [
  "/images/landing/Fiorisce-52.jpg.jpeg",
  "/images/landing/Fiorisce-62.jpg.jpeg",
  "/images/landing/Fiorisce-87.jpg.jpeg",
  "/images/landing/Fiorisce-93.jpg.jpeg",
  "/images/landing/Fiorisce-118.jpg.jpeg",
  "/images/landing/Fiorisce-130.jpg.jpeg",
  "/images/landing/Fiorisce-177.jpg.jpeg",
  "/images/landing/Fiorisce-197.jpg.jpeg",
];

export function HeroSection() {
  const [currentImageIndex, setCurrentImageIndex] = React.useState(0);
  const { dictionary } = useLanguage();

  React.useEffect(() => {
    const interval = setInterval(() => {
      setCurrentImageIndex((prev) => (prev + 1) % heroImages.length);
    }, 5000);

    return () => clearInterval(interval);
  }, []);

  return (
    <section className="relative flex h-[80vh] lg:h-screen min-h-150 w-full items-center justify-center overflow-hidden">
      <div className="absolute inset-0 z-0 bg-neutral-900">
        {heroImages.map((src, index) => (
          <Image
            key={src}
            src={src}
            alt={`${dictionary.landing.hero.imageAlt} ${index + 1}`}
            fill
            sizes="100vw"
            className={`object-cover transition-opacity duration-1000 ease-in-out ${
              index === currentImageIndex ? "opacity-60" : "opacity-0"
            }`}
            priority={index === 0}
          />
        ))}
        <div className="absolute inset-0 bg-blush-900/40 mix-blend-multiply dark:bg-neutral-1000/70" />
      </div>

      <div className="container relative z-10 mx-auto px-4 text-center sm:px-6 lg:px-8">
        <div className="motion-safe:animate-fade-in mx-auto max-w-3xl space-y-8">
          <h1 className="font-fraunces text-h1 max-md:text-h3 text-cornsilk-100 font-bold tracking-tight">
            {dictionary.landing.hero.title}
          </h1>
          <p className="font-inter text-b3 max-md:text-b5 text-cornsilk-200 mx-auto max-w-xl">
            {dictionary.landing.hero.subtitle}
          </p>
          <div className="flex flex-col justify-center gap-4 pt-4 sm:flex-row">
            <Button
              size="lg"
              className="bg-blush-500 text-cornsilk-100 hover:bg-blush-600 border-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-blush-500 focus-visible:ring-offset-2"
              asChild
            >
              <Link href="/shop">{dictionary.landing.hero.primaryCta}</Link>
            </Button>
            <Button
              size="lg"
              variant="outline"
              className="border-cornsilk-300 text-cornsilk-100 hover:bg-cornsilk-100/10 hover:text-cornsilk-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-blush-500 focus-visible:ring-offset-2"
              asChild
            >
              <Link href="/#explore-collection">{dictionary.landing.hero.secondaryCta}</Link>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
