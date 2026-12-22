"use client";

import mixpanel from "mixpanel-browser";

export type AnalyticsEvent =
  | "ai_concierge_message_sent"
  | "ai_concierge_opened"
  | "ai_concierge_recommendation_add_to_cart_clicked"
  | "ai_concierge_recommendation_opened"
  | "ai_concierge_response_received"
  | "analytics_initialized"
  | "cart_cleared"
  | "cart_item_added"
  | "cart_item_quantity_updated"
  | "cart_item_removed"
  | "checkout_delivery_date_selected"
  | "checkout_delivery_method_selected"
  | "checkout_delivery_time_selected"
  | "checkout_login_required"
  | "checkout_paper_bag_toggled"
  | "checkout_started"
  | "checkout_submitted"
  | "checkout_validation_failed"
  | "login_completed"
  | "login_started"
  | "logout_completed"
  | "order_create_failed"
  | "order_created"
  | "page_viewed"
  | "payment_redirect_started"
  | "product_quantity_changed"
  | "product_variant_selected"
  | "product_viewed"
  | "sign_up_completed"
  | "sign_up_started"
  | "whatsapp_contact_clicked";
type AnalyticsProperties = {
  cart_subtotal?: number;
  item_count?: number;
  quantity?: number;
  price?: number;
  cart_add_value?: number;
  item_value?: number;
  [key: string]: unknown;
};

const MIXPANEL_TOKEN = process.env.NEXT_PUBLIC_MIXPANEL_TOKEN || "edafba7c24db460ea89740489095eaea";

let isInitialized = false;

function getMixpanelApiHost() {
  return `${window.location.origin}/api/analytics/mixpanel`;
}

function cleanProperties(properties: AnalyticsProperties = {}) {
  return Object.fromEntries(
    Object.entries(properties).filter(
      ([, value]) =>
        value !== undefined &&
        value !== null &&
        value !== "" &&
        (!Array.isArray(value) || value.length > 0)
    )
  );
}

export function initAnalytics() {
  if (typeof window === "undefined" || isInitialized || !MIXPANEL_TOKEN) return;

  mixpanel.init(MIXPANEL_TOKEN, {
    api_host: getMixpanelApiHost(),
    debug: process.env.NODE_ENV === "development",
    track_pageview: "full-url",
    autocapture: {
      click: true,
      input: false,
      pageview: "full-url",
      rage_click: true,
      dead_click: true,
      scroll: true,
      submit: true,
      capture_text_content: false,
    },
    batch_requests: false,
    persistence: "localStorage",
  });

  mixpanel.register({
    platform: "web",
    app_name: "fiorisce",
    app_environment: process.env.NODE_ENV,
  });

  isInitialized = true;
}

export function trackEvent(eventName: AnalyticsEvent, properties?: AnalyticsProperties) {
  if (typeof window === "undefined") return;
  initAnalytics();
  if (!isInitialized) return;

  mixpanel.track(eventName, cleanProperties(properties));
}

export function identifyUser(
  userId: string,
  profile?: {
    name?: string | null;
    email?: string | null;
    phone?: string | null;
    role?: string | null;
  }
) {
  if (typeof window === "undefined") return;
  initAnalytics();
  if (!isInitialized) return;

  mixpanel.identify(userId);
  mixpanel.people.set(
    cleanProperties({
      $name: profile?.name,
      $email: profile?.email,
      phone: profile?.phone,
      role: profile?.role,
    })
  );
  mixpanel.register(
    cleanProperties({
      user_role: profile?.role,
      is_logged_in: true,
    })
  );
}

export function registerAnalyticsProperties(properties: AnalyticsProperties) {
  if (typeof window === "undefined") return;
  initAnalytics();
  if (!isInitialized) return;

  mixpanel.register(cleanProperties(properties));
}

export function resetAnalytics() {
  if (typeof window === "undefined") return;
  initAnalytics();
  if (!isInitialized) return;

  mixpanel.reset();
}
