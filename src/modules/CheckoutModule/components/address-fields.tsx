"use client";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { MapPin, CheckCircle2, PlusCircle } from "lucide-react";

import type { AddressData } from "@/app/actions/profile";
export function Field({
  id,
  label,
  required,
  type = "text",
  placeholder,
  value,
  onChange,
  className,
  min,
  max,
  step,
}: {
  id: string;
  label: string;
  required?: boolean;
  type?: string;
  placeholder?: string;
  value: string;
  onChange: (v: string) => void;
  className?: string;
  min?: string;
  max?: string;
  step?: string;
}) {
  return (
    <div className={`space-y-2 ${className ?? ""}`}>
      <Label htmlFor={id}>
        {label}
        {required && <span className="text-blush-500 ml-0.5">*</span>}
      </Label>
      <Input
        id={id}
        type={type}
        required={required}
        placeholder={placeholder}
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

// ─── Saved Address Picker ─────────────────────────────────────────────────────

export function SavedAddressPicker({
  addresses,
  selectedId,
  onSelect,
  onUseNew,
}: {
  addresses: AddressData[];
  selectedId: string | null;
  onSelect: (addr: AddressData) => void;
  onUseNew: () => void;
}) {
  if (addresses.length === 0) return null;

  return (
    <div className="space-y-3">
      <p className="text-b6 font-inter font-semibold uppercase tracking-widest text-neutral-400 dark:text-neutral-500">
        Saved addresses
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {addresses.map((addr) => {
          const isSelected = selectedId === addr.id;
          return (
            <button
              key={addr.id}
              type="button"
              onClick={() => onSelect(addr)}
              className={`w-full text-left rounded-2xl border-2 p-4 transition-all duration-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-blush-400 ${
                isSelected
                  ? "border-blush-400 bg-blush-50/60 dark:bg-blush-900/10 dark:border-blush-700"
                  : "border-neutral-200 dark:border-neutral-700 hover:border-blush-300 dark:hover:border-blush-800 bg-white dark:bg-neutral-900"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <MapPin
                  className={`h-4 w-4 mt-0.5 shrink-0 ${
                    isSelected ? "text-blush-500" : "text-neutral-400 dark:text-neutral-500"
                  }`}
                />
                {isSelected && <CheckCircle2 className="h-4 w-4 text-blush-500 shrink-0" />}
              </div>
              <address className="not-italic mt-2 text-b5 font-inter leading-relaxed">
                <p className="font-semibold text-neutral-900 dark:text-cornsilk-100">
                  {addr.recipientName}
                </p>
                <p className="text-neutral-600 dark:text-neutral-400">{addr.address}</p>
                <p className="text-neutral-600 dark:text-neutral-400">
                  {addr.city}, {addr.postalCode}
                </p>
                <p className="text-neutral-400 dark:text-neutral-500 text-b6">{addr.phone}</p>
              </address>
            </button>
          );
        })}

        {/* "Enter a new address" option */}
        <button
          type="button"
          onClick={onUseNew}
          className={`w-full text-left rounded-2xl border-2 border-dashed p-4 transition-all duration-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-blush-400 flex flex-col items-center justify-center gap-2 min-h-30 ${
            selectedId === null
              ? "border-blush-400 bg-blush-50/60 dark:bg-blush-900/10 dark:border-blush-700"
              : "border-neutral-200 dark:border-neutral-700 hover:border-blush-300 dark:hover:border-blush-800"
          }`}
        >
          <PlusCircle
            className={`h-5 w-5 ${selectedId === null ? "text-blush-500" : "text-neutral-400"}`}
          />
          <span className="text-b5 font-inter font-medium text-neutral-600 dark:text-neutral-400">
            Enter a new address
          </span>
        </button>
      </div>
    </div>
  );
}
