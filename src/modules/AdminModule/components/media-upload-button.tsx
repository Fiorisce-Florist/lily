"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  MAX_MEDIA_BYTES,
  MEDIA_TYPES,
  type MediaPurpose,
  type MediaType,
} from "@/lib/media-upload";
import { toast } from "sonner";

export function MediaUploadButton({
  purpose,
  onUploaded,
  onUploadingChange,
  compact = false,
}: {
  purpose: MediaPurpose;
  onUploaded: (url: string) => void;
  onUploadingChange: (uploading: boolean) => void;
  compact?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  async function upload(file: File) {
    if (
      !MEDIA_TYPES.includes(file.type as MediaType) ||
      !file.size ||
      file.size > MAX_MEDIA_BYTES
    ) {
      toast.error("Choose a JPEG, PNG or WebP image up to 10 MB.");
      return;
    }
    setBusy(true);
    onUploadingChange(true);
    try {
      const data = { purpose, contentType: file.type, size: file.size };
      const signed = await fetch("/api/admin/media/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!signed.ok) throw new Error("Could not start upload.");
      const { uploadUrl, uploadId } = await signed.json();
      const result = await fetch(uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type, "If-None-Match": "*" },
        body: file,
      });
      if (!result.ok) throw new Error("Image upload failed.");
      const final = await fetch("/api/admin/media/finalize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, uploadId }),
      });
      if (!final.ok) throw new Error("Could not validate uploaded image.");
      const { url } = await final.json();
      onUploaded(url);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Upload failed. Please retry.");
    } finally {
      setBusy(false);
      onUploadingChange(false);
      if (input.current) input.current.value = "";
    }
  }
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={MEDIA_TYPES.join(",")}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void upload(file);
        }}
      />
      <Button
        type="button"
        variant="outline"
        size={compact ? "sm" : "md"}
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        {busy ? "Uploading..." : compact ? "Upload" : "Upload Image"}
      </Button>
    </>
  );
}
