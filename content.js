console.log('SEO Advisor content script loaded');

// Enhanced platform detection with tech stack details
function detectEcommercePlatform() {
  const techStack = {
    platform: null,
    isProduct: false,
    theme: null,
    plugins: [],
    analytics: [],
    paymentProcessors: [],
  };

  // Shopify detection
  if (
    window.Shopify ||
    document.querySelector('[data-product-id]') ||
    window.location.href.includes('.myshopify.com') ||
    document.querySelector('meta[content*="Shopify"]') ||
    document.querySelector('link[href*="cdn.shopify.com"]')
  ) {
    techStack.platform = 'Shopify';
    techStack.isProduct = true;

    // Detect Shopify theme
    const themeLink = document.querySelector('link[href*="/assets/"]');
    if (themeLink) {
      const themeMatch = themeLink.href.match(/themes\/(\d+)\//);
      if (themeMatch) techStack.theme = `Theme ID: ${themeMatch[1]}`;
    }

    // Detect Shopify apps
    if (document.querySelector('[data-klaviyo]'))
      techStack.plugins.push('Klaviyo');
    if (document.querySelector('[class*="yotpo"]'))
      techStack.plugins.push('Yotpo Reviews');
    if (document.querySelector('[id*="smile-ui"]'))
      techStack.plugins.push('Smile.io');
    if (window.boostPFSConfig) techStack.plugins.push('Boost Product Filter');
  }

  // WooCommerce (WordPress)
  else if (
    document.body.classList.contains('woocommerce') ||
    document.body.classList.contains('single-product') ||
    document.querySelector('.woocommerce-product')
  ) {
    techStack.platform = 'WooCommerce';
    techStack.isProduct = true;

    // Detect WordPress theme
    const wpTheme = document.querySelector('link[href*="wp-content/themes"]');
    if (wpTheme) {
      const themeMatch = wpTheme.href.match(/themes\/([^\/]+)\//);
      if (themeMatch) techStack.theme = themeMatch[1];
    }
  }

  // BigCommerce
  else if (
    window.BigCommerce ||
    document.querySelector('meta[name="stencil-config"]') ||
    document.querySelector('[data-product-id][data-bigcommerce]')
  ) {
    techStack.platform = 'BigCommerce';
    techStack.isProduct = true;
  }

  // Wix Stores
  else if (
    document.querySelector('meta[name="generator"][content*="Wix"]') ||
    window.wixBiSession
  ) {
    techStack.platform = 'Wix Stores';
    techStack.isProduct = !!document.querySelector(
      '[data-hook="product-item"]',
    );
  }

  // Squarespace Commerce
  else if (
    document.body.classList.contains('squarespace') ||
    document.querySelector('meta[name="generator"][content*="Squarespace"]')
  ) {
    techStack.platform = 'Squarespace';
    techStack.isProduct = !!document.querySelector('.ProductItem');
  }

  // Webflow (with Ecommerce)
  else if (
    document.querySelector('html[data-wf-site]') ||
    document.querySelector('meta[name="generator"][content*="Webflow"]')
  ) {
    techStack.platform = 'Webflow';
    techStack.isProduct = !!document.querySelector('[data-wf-product-id]');
  }

  // Generic ecommerce detection (fallback)
  else {
    const hasProductSchema = !!document.querySelector(
      'script[type="application/ld+json"]',
    );
    const hasAddToCart = !!document.querySelector(
      '[class*="add-to-cart"], [class*="addToCart"], [id*="add-to-cart"], [class*="buy-now"]',
    );
    const hasPrice = !!document.querySelector(
      '[class*="price"], [itemprop="price"]',
    );

    if (hasProductSchema || (hasAddToCart && hasPrice)) {
      techStack.platform = 'Custom/Unknown';
      techStack.isProduct = true;
    }
  }

  // Detect analytics
  if (window.ga || window.gtag) techStack.analytics.push('Google Analytics');
  if (window.fbq) techStack.analytics.push('Facebook Pixel');
  if (window._tfa) techStack.analytics.push('TikTok Pixel');
  if (window.klaviyo) techStack.analytics.push('Klaviyo');

  // Detect payment processors
  if (document.querySelector('script[src*="stripe"]'))
    techStack.paymentProcessors.push('Stripe');
  if (document.querySelector('script[src*="paypal"]'))
    techStack.paymentProcessors.push('PayPal');
  if (document.querySelector('script[src*="square"]'))
    techStack.paymentProcessors.push('Square');
  if (document.querySelector('script[src*="klarna"]'))
    techStack.paymentProcessors.push('Klarna');
  if (document.querySelector('script[src*="afterpay"]'))
    techStack.paymentProcessors.push('Afterpay');

  return techStack;
}

// Create floating button
function createFloatingButton() {
  if (document.getElementById('seo-advisor-float-btn')) return;

  const button = document.createElement('div');
  button.id = 'seo-advisor-float-btn';
  button.innerHTML = `
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <path d="M9 11l3 3L22 4"></path>
      <path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11"></path>
    </svg>
    <span>Analyze SEO</span>
  `;

  button.addEventListener('click', () => {
    console.log('Floating button clicked');
    chrome.runtime.sendMessage({ action: 'openSidePanel' });

    const pageData = scrapePageData();
    chrome.runtime.sendMessage({
      action: 'pageData',
      data: pageData,
    });
  });

  document.body.appendChild(button);
  console.log('Floating button added');
}

function removeFloatingButton() {
  const button = document.getElementById('seo-advisor-float-btn');
  if (button) button.remove();
}

// Update scrapePageData to use new detection
function scrapePageData() {
  const techStack = detectEcommercePlatform();
  console.log('Tech stack detected:', techStack);

  const data = {
    platform: techStack.platform,
    techStack: techStack, // Include full tech stack
    url: window.location.href,
    domain: window.location.hostname,
    title: document.title,
    metaDescription:
      document.querySelector('meta[name="description"]')?.content || '',
    h1: document.querySelector('h1')?.textContent.trim() || '',
    h2s: Array.from(document.querySelectorAll('h2')).map((h) =>
      h.textContent.trim(),
    ),

    bodyText: document.body.innerText,
    wordCount: document.body.innerText.split(/\s+/).length,

    hasProductSchema: false,
    schemaData: getSchemaData(),

    internalLinks: Array.from(document.querySelectorAll('a[href^="/"]')).length,

    images: Array.from(document.querySelectorAll('img'))
      .slice(0, 10)
      .map((img) => ({
        src: img.src,
        alt: img.alt || '',
      })),

    productData: getProductData(techStack.platform),

    timestamp: new Date().toISOString(),
  };

  data.hasProductSchema = data.schemaData.some(
    (schema) =>
      schema['@type'] === 'Product' ||
      (Array.isArray(schema['@graph']) &&
        schema['@graph'].some((item) => item['@type'] === 'Product')),
  );

  console.log('Scraped data:', data);
  return data;
}

function getProductData(platform) {
  const productData = {
    title: '',
    price: '',
    hasAddToCart: false,
  };

  if (platform === 'shopify') {
    productData.title =
      document.querySelector('[data-product-title]')?.textContent ||
      document.querySelector('.product-title')?.textContent ||
      document.querySelector('.product__title')?.textContent ||
      '';
    productData.price =
      document.querySelector('[data-product-price]')?.textContent ||
      document.querySelector('.product-price')?.textContent ||
      document.querySelector('.price')?.textContent ||
      '';
    productData.hasAddToCart = !!document.querySelector(
      '[name="add"], .product-form__submit',
    );
  } else if (platform === 'woocommerce') {
    productData.title =
      document.querySelector('.product_title')?.textContent || '';
    productData.price =
      document.querySelector('.woocommerce-Price-amount')?.textContent || '';
    productData.hasAddToCart = !!document.querySelector(
      '.single_add_to_cart_button',
    );
  } else {
    productData.title = document.querySelector('h1')?.textContent || '';
    productData.price =
      document.querySelector('[itemprop="price"], [class*="price"]')
        ?.textContent || '';
    productData.hasAddToCart = !!document.querySelector(
      '[class*="add-to-cart"], [class*="addToCart"]',
    );
  }

  return productData;
}

function getSchemaData() {
  const scripts = document.querySelectorAll(
    'script[type="application/ld+json"]',
  );
  const schemas = [];

  scripts.forEach((script) => {
    try {
      const json = JSON.parse(script.textContent);
      schemas.push(json);
    } catch (e) {}
  });

  return schemas;
}

function init() {
  const detection = detectEcommercePlatform();
  console.log('Init - detection:', detection);

  if (detection.isProduct) {
    createFloatingButton();
    sendPageData();
  } else {
    removeFloatingButton();
  }
}

function sendPageData() {
  const pageData = scrapePageData();
  chrome.runtime.sendMessage({
    action: 'pageData',
    data: pageData,
  });
}

// Run on page load
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

// Listen for requests from side panel
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  console.log('Content script received message:', request);

  if (request.action === 'getPageData') {
    const data = scrapePageData();
    sendResponse({ data: data });
  }
  return true;
});

// Re-check on URL changes (for SPAs)
let lastUrl = location.href;
new MutationObserver(() => {
  const url = location.href;
  if (url !== lastUrl) {
    lastUrl = url;
    setTimeout(init, 500);
  }
}).observe(document, { subtree: true, childList: true });
