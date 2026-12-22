"use client";

import { useEffect } from "react";
import { useLanguage } from "@/config/use-language";

export function LanguageDocumentSync() {
  const { language } = useLanguage();

  useEffect(() => {
    document.documentElement.lang = language === "ID" ? "id" : "en";
  }, [language]);

  return null;
}
