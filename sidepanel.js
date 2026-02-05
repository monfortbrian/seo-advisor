console.log('Side panel loaded');

// Usage tracking
let usageData = {
  totalScans: 0,
  scansThisMonth: 0,
  lastResetDate: null,
  isPro: false,
  plan: 'free', // 'free', 'starter', 'professional', 'team'
};

const USAGE_LIMITS = {
  free: 5,
  Starter: 50,
  Professional: -1, // unlimited
  Team: -1, // unlimited
};

// Load usage data on startup
chrome.storage.local.get(['usageData'], (result) => {
  if (result.usageData) {
    usageData = result.usageData;

    // Reset monthly counter if it's a new month
    const now = new Date();
    const lastReset = usageData.lastResetDate
      ? new Date(usageData.lastResetDate)
      : null;

    if (
      !lastReset ||
      lastReset.getMonth() !== now.getMonth() ||
      lastReset.getFullYear() !== now.getFullYear()
    ) {
      usageData.scansThisMonth = 0;
      usageData.lastResetDate = now.toISOString();
      saveUsageData();
    }
  }
});

function saveUsageData() {
  chrome.storage.local.set({ usageData });
}

function canAnalyze() {
  const limit = USAGE_LIMITS[usageData.plan];
  if (limit === -1) return true; // unlimited
  return usageData.scansThisMonth < limit;
}

function getRemainingScans() {
  const limit = USAGE_LIMITS[usageData.plan];
  if (limit === -1) return 'Unlimited';
  return Math.max(0, limit - usageData.scansThisMonth);
}

// Clear button handler
document.addEventListener('DOMContentLoaded', () => {
  const clearBtn = document.getElementById('clearBtn');
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      console.log('Clear button clicked');
      clearResults();
    });
  }
});

// Auto-analyze when side panel opens
window.addEventListener('load', async () => {
  console.log('Side panel window loaded');

  try {
    const result = await chrome.storage.local.get('currentPageData');
    console.log('Cached data:', result);

    if (result.currentPageData && result.currentPageData.url) {
      console.log('Found cached data, analyzing...');
      const issues = analyzeData(result.currentPageData);
      displayResults(issues, result.currentPageData);
    } else {
      console.log('No cached data, showing prompt');
      showAnalyzePrompt();
    }
  } catch (error) {
    console.error('Error loading cached data:', error);
    showAnalyzePrompt();
  }
});

// Manual analyze button
document.getElementById('analyzeBtn').addEventListener('click', () => {
  console.log('Analyze button clicked');

  // Check usage limit
  if (!canAnalyze()) {
    showUpgradeModal('limit-reached');
    return;
  }

  analyzeCurrentPage();
});

// Clear results function
function clearResults() {
  document.getElementById('results').classList.add('hidden');
  document.getElementById('loading').classList.add('hidden');
  document.getElementById('notShopify').classList.remove('hidden');

  chrome.storage.local.remove('currentPageData', () => {
    console.log('Cleared stored data');
  });

  showAnalyzePrompt();
}

function showAnalyzePrompt() {
  document.getElementById('results').classList.add('hidden');
  document.getElementById('loading').classList.add('hidden');
  const notShopify = document.getElementById('notShopify');
  notShopify.classList.remove('hidden');

  const remaining = getRemainingScans();
  notShopify.innerHTML = `
    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
      <circle cx="12" cy="12" r="10"></circle>
      <line x1="12" y1="8" x2="12" y2="12"></line>
      <line x1="12" y1="16" x2="12.01" y2="16"></line>
    </svg>
    <h3>Ready to analyze</h3>
    <p>Click Analyze to check this page's SEO</p>
    <p style="font-size: 12px; color: var(--text-tertiary); margin-top: 8px;">
      ${remaining} ${remaining === 1 ? 'scan' : 'scans'} remaining this month
    </p>
  `;
}

async function analyzeCurrentPage() {
  console.log('Starting analysis...');
  showLoading();

  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    console.log('Current tabs:', tabs);

    if (!tabs || tabs.length === 0) {
      showError('Cannot access current tab');
      return;
    }

    const tab = tabs[0];
    console.log('Analyzing tab:', tab.id, tab.url);

    // Try to inject content script if not already present
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['content.js'],
      });
      console.log('Content script injected');
      await new Promise((resolve) => setTimeout(resolve, 500));
    } catch (injectError) {
      console.log(
        'Content script already present or injection failed:',
        injectError,
      );
    }

    chrome.tabs.sendMessage(tab.id, { action: 'getPageData' }, (response) => {
      if (chrome.runtime.lastError) {
        console.error('Chrome runtime error:', chrome.runtime.lastError);
        showRefreshing();
        chrome.tabs.reload(tab.id, {}, () => {
          setTimeout(() => {
            analyzeCurrentPage();
          }, 2000);
        });
        return;
      }

      console.log('Received response:', response);

      if (response && response.data) {
        // Increment usage counter
        usageData.totalScans++;
        usageData.scansThisMonth++;
        saveUsageData();

        chrome.storage.local.set({ currentPageData: response.data });
        console.log('Saved data to storage');

        const issues = analyzeData(response.data);
        console.log('Analysis complete. Issues:', issues);
        displayResults(issues, response.data);
      } else {
        console.log('No valid data received');
        showNotEcommerce();
      }
    });
  } catch (error) {
    console.error('Error in analyzeCurrentPage:', error);
    showError('Error analyzing page: ' + error.message);
  }
}

function showRefreshing() {
  document.getElementById('loading').classList.remove('hidden');
  document.getElementById('results').classList.add('hidden');
  document.getElementById('notShopify').classList.add('hidden');

  const loadingDiv = document.getElementById('loading');
  loadingDiv.innerHTML = `
    <div class="spinner"></div>
    <p>Refreshing page...</p>
  `;
}

function analyzeData(data) {
  console.log('Analyzing data:', data);

  const issues = {
    major: [],
    minor: [],
    patch: [],
  };

  if (!data.platform || data.platform === null) {
    console.log('Not a product page');
    return issues;
  }

  const platformName =
    data.platform === 'shopify'
      ? 'Shopify'
      : data.platform === 'woocommerce'
        ? 'WooCommerce'
        : 'your platform';

  const adminPath =
    data.platform === 'shopify'
      ? 'Shopify Admin → Products → [Product]'
      : data.platform === 'woocommerce'
        ? 'WordPress Admin → Products → [Product]'
        : 'Admin panel → Products';

  // Check 1: Product Schema
  if (!data.hasProductSchema) {
    issues.major.push({
      title: 'Missing Product Schema',
      businessImpact:
        'Your products won\'t show star ratings, price, or "In Stock" badges in Google search results. Shoppers see these details on competitor listings and click them instead of yours.',
      technicalImpact: "Google can't display rich results",
      fix: 'Add product schema markup',
      where:
        data.platform === 'shopify'
          ? 'Shopify Admin → Online Store → Themes → Actions → Edit Code → Layout/theme.liquid'
          : 'Theme files or use a schema plugin',
      code: getSchemaCode(data),
      autoFixAvailable: true,
      guideAvailable: true,
    });
  }

  // Check 2: Title tag keyword
  const keyword = extractMainKeyword(data.productData.title || data.h1);
  if (
    keyword &&
    keyword.length > 2 &&
    !data.title.toLowerCase().includes(keyword.toLowerCase())
  ) {
    issues.major.push({
      title: 'Main keyword missing from page title',
      businessImpact: `When people search for "${keyword}", Google doesn't know this page is relevant. Your page won't show up in search results, meaning zero free traffic from Google.`,
      technicalImpact: "Title tag doesn't contain primary keyword",
      fix: `Include "${keyword}" in your page title`,
      where: `${adminPath} → Search Engine Listing Preview`,
      before: data.title,
      after: `${keyword} - ${data.title.substring(0, 50)}`,
      autoFixAvailable: true,
      guideAvailable: true,
    });
  }

  // Check 3: Word count
  if (data.wordCount < 500) {
    issues.minor.push({
      title: `Product description is too short (${data.wordCount} words)`,
      businessImpact:
        'Google prefers detailed, helpful content. Competitors with 800+ words rank higher because Google sees them as more useful. Thin content = buried in search results.',
      technicalImpact: 'Content word count below recommended 800 words',
      fix: 'Expand your product description with details, FAQs, sizing guides, and use cases',
      where: `${adminPath} → Description`,
      autoFixAvailable: false,
      guideAvailable: true,
      suggestion:
        "Add sections like: Product Details, Size Guide, Care Instructions, What's Included, Customer Reviews",
    });
  }

  // Check 4: Internal links
  if (data.internalLinks < 3) {
    issues.minor.push({
      title: `Only ${data.internalLinks} internal links on this page`,
      businessImpact:
        'Internal links help Google understand your site structure and spread authority across pages. Without them, Google sees your products as disconnected islands. More links = better rankings for all products.',
      technicalImpact: 'Insufficient internal linking',
      fix: 'Link to related products, collections, and blog posts',
      where: `${adminPath} → Description`,
      autoFixAvailable: false,
      guideAvailable: true,
      suggestion:
        'Add links to: Related products, Product collections, Size guides, Blog posts about this product type',
    });
  }

  // Check 5: Meta description
  if (!data.metaDescription || data.metaDescription.length === 0) {
    issues.patch.push({
      title: 'Missing meta description',
      businessImpact:
        "The text under your link in Google search is what makes people click. Without a meta description, Google shows random text from your page - often unhelpful and unappealing. You're losing clicks to competitors.",
      technicalImpact: 'No meta description tag',
      fix: 'Write a 150-160 character description that includes your main keyword and tells shoppers why to click',
      where: `${adminPath} → Search Engine Listing Preview`,
      autoFixAvailable: false,
      guideAvailable: true,
    });
  } else if (data.metaDescription.length < 120) {
    issues.patch.push({
      title: `Meta description is too short (${data.metaDescription.length} characters)`,
      businessImpact:
        "You're wasting valuable space in Google search results. Longer descriptions (150-160 chars) give you more room to convince shoppers to click your link instead of competitors.",
      technicalImpact: 'Meta description under optimal length',
      fix: 'Expand to 150-160 characters with benefits and a call-to-action',
      where: `${adminPath} → Search Engine Listing Preview`,
      before: data.metaDescription,
      after:
        data.metaDescription +
        ' Add key benefits and why shoppers should buy from you.',
      autoFixAvailable: false,
      guideAvailable: true,
    });
  }

  // Check 6: H1 matches title
  if (
    data.h1 &&
    data.title &&
    data.h1.length > 10 &&
    !data.title.toLowerCase().includes(data.h1.toLowerCase().substring(0, 20))
  ) {
    issues.patch.push({
      title: "Page heading doesn't match title tag",
      businessImpact:
        "When your H1 heading and title tag don't align, Google gets confused about your page topic. This hurts rankings because Google prefers clear, consistent signals.",
      technicalImpact: 'H1 and title tag mismatch',
      fix: 'Make your H1 heading similar to your page title',
      where: 'Theme settings or page content editor',
      autoFixAvailable: false,
      guideAvailable: true,
    });
  }

  // Check 7: Image alt text
  const missingAlt = data.images.filter(
    (img) => !img.alt || img.alt.trim() === '',
  ).length;
  if (missingAlt > 0) {
    issues.patch.push({
      title: `${missingAlt} product images missing alt text`,
      businessImpact:
        'Alt text helps your images show up in Google Image search - a major source of free traffic. It also makes your site accessible to visually impaired shoppers. Missing alt text = losing customers.',
      technicalImpact: 'Images lack descriptive alt attributes',
      fix: 'Add descriptive alt text to all product images',
      where: `${adminPath} → Media`,
      autoFixAvailable: false,
      guideAvailable: true,
      suggestion:
        'Good alt text: "Blue cotton t-shirt front view" not "IMG_1234.jpg"',
    });
  }

  console.log('Analysis complete. Found issues:', issues);
  return issues;
}

function displayResults(issues, data) {
  console.log('Displaying results...');

  document.getElementById('majorCount').textContent = issues.major.length;
  document.getElementById('minorCount').textContent = issues.minor.length;
  document.getElementById('patchCount').textContent = issues.patch.length;

  const issuesList = document.getElementById('issuesList');
  issuesList.innerHTML = '';

  if (data && data.domain) {
    const platformContainer = createPlatformBadge(data);
    issuesList.appendChild(platformContainer);
  }

  const totalIssues =
    issues.major.length + issues.minor.length + issues.patch.length;

  if (totalIssues === 0) {
    const successState = document.createElement('div');
    successState.className = 'success-state';
    successState.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
        <polyline points="22 4 12 14.01 9 11.01"></polyline>
      </svg>
      <h3>No Issues Found</h3>
      <p>This page has no major SEO issues detected</p>
    `;
    issuesList.appendChild(successState);
  } else {
    if (issues.major.length > 0) {
      const majorHeader = document.createElement('div');
      majorHeader.className = 'section-header critical';
      majorHeader.textContent = 'Critical Issues';
      issuesList.appendChild(majorHeader);

      issues.major.forEach((issue) => {
        const card = createIssueCard(issue, 'critical');
        issuesList.appendChild(card);
      });
    }

    if (issues.minor.length > 0) {
      const minorHeader = document.createElement('div');
      minorHeader.className = 'section-header warning';
      minorHeader.textContent = 'Improvements';
      issuesList.appendChild(minorHeader);

      issues.minor.forEach((issue) => {
        const card = createIssueCard(issue, 'warning');
        issuesList.appendChild(card);
      });
    }

    if (issues.patch.length > 0) {
      const patchHeader = document.createElement('div');
      patchHeader.className = 'section-header info';
      patchHeader.textContent = 'Quick Fixes';
      issuesList.appendChild(patchHeader);

      issues.patch.forEach((issue) => {
        const card = createIssueCard(issue, 'info');
        issuesList.appendChild(card);
      });
    }
  }

  hideLoading();
  document.getElementById('results').classList.remove('hidden');
  console.log('Results displayed');
}

function createPlatformBadge(data) {
  const container = document.createElement('div');
  container.className = 'platform-container';

  const domainSection = document.createElement('div');
  domainSection.className = 'domain-section';

  const domainText = document.createElement('div');
  domainText.className = 'domain-text';
  domainText.textContent = data.domain;
  domainSection.appendChild(domainText);

  const techButton = document.createElement('button');
  techButton.className = 'tech-button';
  techButton.innerHTML = `
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <circle cx="12" cy="12" r="10"></circle>
      <line x1="2" y1="12" x2="22" y2="12"></line>
      <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path>
    </svg>
  `;

  const tooltip = document.createElement('div');
  tooltip.className = 'tech-tooltip hidden';

  let tooltipContent = '<div class="tech-tooltip-header">Tech Stack</div>';

  if (data.platform) {
    tooltipContent += `
      <div class="tech-section">
        <div class="tech-section-title">Platform</div>
        <div class="tech-item">${data.platform}</div>
      </div>
    `;
  }

  if (data.techStack?.theme) {
    tooltipContent += `
      <div class="tech-section">
        <div class="tech-section-title">Theme</div>
        <div class="tech-item">${data.techStack.theme}</div>
      </div>
    `;
  }

  if (data.techStack?.plugins && data.techStack.plugins.length > 0) {
    tooltipContent += `
      <div class="tech-section">
        <div class="tech-section-title">Apps/Plugins</div>
        ${data.techStack.plugins.map((plugin) => `<div class="tech-item">${plugin}</div>`).join('')}
      </div>
    `;
  }

  if (data.techStack?.analytics && data.techStack.analytics.length > 0) {
    tooltipContent += `
      <div class="tech-section">
        <div class="tech-section-title">Analytics</div>
        ${data.techStack.analytics.map((tool) => `<div class="tech-item">${tool}</div>`).join('')}
      </div>
    `;
  }

  if (
    data.techStack?.paymentProcessors &&
    data.techStack.paymentProcessors.length > 0
  ) {
    tooltipContent += `
      <div class="tech-section">
        <div class="tech-section-title">Payments</div>
        ${data.techStack.paymentProcessors.map((proc) => `<div class="tech-item">${proc}</div>`).join('')}
      </div>
    `;
  }

  tooltip.innerHTML = tooltipContent;

  techButton.addEventListener('click', (e) => {
    e.stopPropagation();
    tooltip.classList.toggle('hidden');
  });

  document.addEventListener('click', (e) => {
    if (!techButton.contains(e.target)) {
      tooltip.classList.add('hidden');
    }
  });

  domainSection.appendChild(techButton);
  domainSection.appendChild(tooltip);
  container.appendChild(domainSection);

  return container;
}

function createIssueCard(issue, severity) {
  const card = document.createElement('div');
  card.className = `issue-card ${severity}`;

  const title = document.createElement('div');
  title.className = 'issue-title';
  title.textContent = issue.title;
  card.appendChild(title);

  const whyMatters = document.createElement('div');
  whyMatters.className = 'issue-why';
  whyMatters.innerHTML = `<strong>Why this matters:</strong> ${issue.businessImpact}`;
  card.appendChild(whyMatters);

  const actionsContainer = document.createElement('div');
  actionsContainer.className = 'issue-actions';

  if (issue.autoFixAvailable) {
    const autoFixBtn = document.createElement('button');
    autoFixBtn.className = 'action-btn action-primary';
    autoFixBtn.innerHTML = `
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <polyline points="20 6 9 17 4 12"></polyline>
      </svg>
      <div>
        <div class="action-title">Fix Automatically</div>
        <div class="action-subtitle">Upgrade to Pro</div>
      </div>
    `;
    autoFixBtn.onclick = () => handleAutoFix(issue);
    actionsContainer.appendChild(autoFixBtn);
  }

  if (issue.guideAvailable) {
    const guideBtn = document.createElement('button');
    guideBtn.className = 'action-btn action-secondary';
    guideBtn.innerHTML = `
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <circle cx="12" cy="12" r="10"></circle>
        <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path>
        <line x1="12" y1="17" x2="12.01" y2="17"></line>
      </svg>
      <div>
        <div class="action-title">Show Me How to Fix</div>
        <div class="action-subtitle">Step-by-step visual guide</div>
      </div>
    `;
    guideBtn.onclick = () => handleShowGuide(issue);
    actionsContainer.appendChild(guideBtn);
  }

  const manualToggle = document.createElement('button');
  manualToggle.className = 'manual-toggle';
  manualToggle.textContent = 'Show technical details ▼';
  manualToggle.onclick = (e) => toggleManualInstructions(e.target);
  actionsContainer.appendChild(manualToggle);

  const manualContent = document.createElement('div');
  manualContent.className = 'manual-content hidden';

  const manualLabel = document.createElement('div');
  manualLabel.className = 'manual-label';
  manualLabel.textContent = 'For developers:';
  manualContent.appendChild(manualLabel);

  const manualWhere = document.createElement('div');
  manualWhere.className = 'manual-where';
  manualWhere.innerHTML = `<strong>Location:</strong> ${issue.where}`;
  manualContent.appendChild(manualWhere);

  if (issue.suggestion) {
    const manualSuggestion = document.createElement('div');
    manualSuggestion.className = 'manual-suggestion';
    manualSuggestion.innerHTML = `<strong>Suggestion:</strong> ${issue.suggestion}`;
    manualContent.appendChild(manualSuggestion);
  }

  if (issue.before && issue.after) {
    const beforeAfterContainer = document.createElement('div');
    beforeAfterContainer.className = 'before-after-container';

    const beforeBlock = document.createElement('div');
    beforeBlock.className = 'before-block';

    const beforeLabel = document.createElement('div');
    beforeLabel.className = 'code-label';
    beforeLabel.textContent = 'Before';
    beforeBlock.appendChild(beforeLabel);

    const beforeCode = document.createElement('div');
    beforeCode.className = 'text-code';
    beforeCode.textContent = issue.before;
    beforeBlock.appendChild(beforeCode);

    beforeAfterContainer.appendChild(beforeBlock);

    const afterBlock = document.createElement('div');
    afterBlock.className = 'after-block';

    const afterLabel = document.createElement('div');
    afterLabel.className = 'code-label';
    afterLabel.textContent = 'After';
    afterBlock.appendChild(afterLabel);

    const afterCode = document.createElement('div');
    afterCode.className = 'text-code';
    afterCode.textContent = issue.after;
    afterBlock.appendChild(afterCode);

    const afterCopyBtn = document.createElement('button');
    afterCopyBtn.className = 'btn-copy';
    afterCopyBtn.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
      </svg>
      Copy
    `;
    afterCopyBtn.onclick = () => copyToClipboard(issue.after, afterCopyBtn);
    afterBlock.appendChild(afterCopyBtn);

    beforeAfterContainer.appendChild(afterBlock);
    manualContent.appendChild(beforeAfterContainer);
  }

  if (issue.code) {
    const codeContainer = document.createElement('div');
    codeContainer.className = 'code-container';

    const codeLabel = document.createElement('div');
    codeLabel.className = 'code-label';
    codeLabel.textContent = 'Code to add';
    codeContainer.appendChild(codeLabel);

    const codeBlock = document.createElement('div');
    codeBlock.className = 'code-block';

    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.textContent = issue.code;
    pre.appendChild(code);
    codeBlock.appendChild(pre);

    codeContainer.appendChild(codeBlock);

    const codeCopyBtn = document.createElement('button');
    codeCopyBtn.className = 'btn-copy';
    codeCopyBtn.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
      </svg>
      Copy Code
    `;
    codeCopyBtn.onclick = () => copyToClipboard(issue.code, codeCopyBtn);
    codeContainer.appendChild(codeCopyBtn);

    manualContent.appendChild(codeContainer);
  }

  actionsContainer.appendChild(manualContent);
  card.appendChild(actionsContainer);

  return card;
}

function toggleManualInstructions(button) {
  const manualContent = button.nextElementSibling;
  const isHidden = manualContent.classList.contains('hidden');

  if (isHidden) {
    manualContent.classList.remove('hidden');
    button.textContent = 'Hide technical details ▲';
  } else {
    manualContent.classList.add('hidden');
    button.textContent = 'Show technical details ▼';
  }
}

function handleAutoFix(issue) {
  showUpgradeModal('auto-fix');
}

// Helper functions
function extractMainKeyword(title) {
  if (!title) return '';
  const parts = title.split(/[-|]/);
  return parts[0].trim();
}

function getSchemaCode(data) {
  const title = data.productData?.title || data.h1 || 'Product Name';
  const description = data.metaDescription || 'Product description';
  const image = data.images && data.images.length > 0 ? data.images[0].src : '';
  const price = data.productData?.price
    ? data.productData.price.replace(/[^0-9.]/g, '')
    : '0';

  return `<script type="application/ld+json">
{
  "@context": "https://schema.org/",
  "@type": "Product",
  "name": "${title}",
  "description": "${description}",
  "image": "${image}",
  "offers": {
    "@type": "Offer",
    "price": "${price}",
    "priceCurrency": "USD",
    "availability": "https://schema.org/InStock"
  }
}
</script>`;
}

function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function copyToClipboard(text, button) {
  navigator.clipboard
    .writeText(text)
    .then(() => {
      button.classList.add('copied');
      const originalHTML = button.innerHTML;
      button.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <polyline points="20 6 9 17 4 12"></polyline>
      </svg>
      Copied
    `;

      setTimeout(() => {
        button.classList.remove('copied');
        button.innerHTML = originalHTML;
      }, 2000);
    })
    .catch((err) => {
      console.error('Copy failed:', err);
    });
}

function showLoading() {
  document.getElementById('loading').classList.remove('hidden');
  document.getElementById('results').classList.add('hidden');
  document.getElementById('notShopify').classList.add('hidden');
}

function hideLoading() {
  document.getElementById('loading').classList.add('hidden');
}

function showNotEcommerce() {
  hideLoading();
  document.getElementById('notShopify').classList.remove('hidden');
  document.getElementById('notShopify').innerHTML = `
    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
      <circle cx="12" cy="12" r="10"></circle>
      <line x1="12" y1="8" x2="12" y2="12"></line>
      <line x1="12" y1="16" x2="12.01" y2="16"></line>
    </svg>
    <h3>Not an ecommerce page</h3>
    <p>Navigate to a product page and try again</p>
  `;
}

function showError(message) {
  hideLoading();
  document.getElementById('notShopify').classList.remove('hidden');
  document.getElementById('notShopify').innerHTML = `
    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
      <circle cx="12" cy="12" r="10"></circle>
      <line x1="15" y1="9" x2="9" y2="15"></line>
      <line x1="9" y1="9" x2="15" y2="15"></line>
    </svg>
    <h3>Error</h3>
    <p>${message}</p>
  `;
}

// ===========================
// GUIDE MODAL SYSTEM
// ===========================

let currentGuide = null;
let currentStep = 0;

function handleShowGuide(issue) {
  currentGuide = createGuideSteps(issue);
  currentStep = 0;
  showGuideModal();
}

function createGuideSteps(issue) {
  const steps = [];

  if (issue.title.includes('Product Schema')) {
    steps.push({
      title: 'Open Your Theme Editor',
      description:
        'First, we need to access your theme code to add the schema markup.',
      instructions: [
        'Go to your Shopify Admin dashboard',
        'Click "Online Store" in the left sidebar',
        'Click on "Themes"',
        'Find your active theme (it will say "Current theme")',
      ],
      screenshot: null,
    });

    steps.push({
      title: 'Edit Theme Code',
      description:
        "Now we'll open the code editor where you'll paste the schema.",
      instructions: [
        'Click "Actions" next to your theme',
        'Select "Edit code" from the dropdown',
        'Wait for the code editor to load',
        "You'll see a file tree on the left side",
      ],
      screenshot: null,
    });

    steps.push({
      title: 'Add Schema Code',
      description: 'Find the right file and paste the product schema code.',
      instructions: [
        'In the left sidebar, find the "Layout" folder',
        'Click on "theme.liquid" to open it',
        'Press Ctrl+F (or Cmd+F on Mac) to open search',
        'Search for "</head>" (without quotes)',
        'Paste the code RIGHT BEFORE the </head> tag',
        'Click the green "Save" button in the top right',
      ],
      code: issue.code,
      screenshot: null,
    });

    steps.push({
      title: 'Verify It Works',
      description: "Let's make sure the schema was added correctly.",
      instructions: [
        'Go to your product page in a new tab',
        'Right-click anywhere → select "View Page Source"',
        'Press Ctrl+F and search for "schema.org/Product"',
        "If you see it, you're done! ✓",
        'Test it: Go to Google Rich Results Test and paste your product URL',
      ],
      screenshot: null,
    });
  } else if (issue.title.includes('keyword') && issue.title.includes('title')) {
    steps.push({
      title: 'Navigate to Product Editor',
      description:
        "Let's update your product page title to include the main keyword.",
      instructions: [
        'Go to Shopify Admin → Products',
        'Find and click on the product you want to optimize',
        'Scroll down to find "Search engine listing" section',
      ],
      screenshot: null,
    });

    steps.push({
      title: 'Edit Page Title',
      description: "Now we'll add your main keyword to the title tag.",
      instructions: [
        'Click "Edit website SEO"',
        'Find the "Page title" field',
        'Update it to include your keyword at the start',
        'Example: Change "Cotton T-Shirt" to "Organic Cotton T-Shirt - Sustainable Fashion"',
      ],
      before: issue.before,
      after: issue.after,
      screenshot: null,
    });

    steps.push({
      title: 'Save Changes',
      description: 'Save and verify your changes.',
      instructions: [
        'Click "Save" at the bottom of the SEO section',
        'Visit your product page to confirm changes',
        'View page source and check the <title> tag',
      ],
      screenshot: null,
    });
  } else if (issue.title.includes('Meta description')) {
    steps.push({
      title: 'Open SEO Settings',
      description: "Let's add a compelling meta description.",
      instructions: [
        'Go to Shopify Admin → Products',
        'Select your product',
        'Scroll to "Search engine listing"',
        'Click "Edit website SEO"',
      ],
      screenshot: null,
    });

    steps.push({
      title: 'Write Meta Description',
      description:
        'Create a 150-160 character description that sells your product.',
      instructions: [
        'Find the "Description" field',
        'Write a compelling description (150-160 chars)',
        'Include your main keyword naturally',
        'Add a benefit or call-to-action',
        'Example: "Premium organic cotton t-shirt. Soft, sustainable, and made in USA. Free shipping over $50. Shop now!"',
      ],
      after: issue.after,
      screenshot: null,
    });

    steps.push({
      title: 'Save & Verify',
      description: 'Make sure your description shows up correctly.',
      instructions: [
        'Click "Save"',
        'View your product page source code',
        'Search for <meta name="description"',
        'Verify your new description is there',
      ],
      screenshot: null,
    });
  } else {
    steps.push({
      title: 'Access Your Admin Panel',
      description: 'Navigate to where you can make this change.',
      instructions: [
        'Log into your store admin',
        `Navigate to: ${issue.where}`,
        'Find the relevant section',
      ],
      screenshot: null,
    });

    steps.push({
      title: 'Make the Change',
      description: issue.fix,
      instructions: [
        'Follow the recommendation from the analysis',
        'Make the suggested changes',
        'Double-check everything looks correct',
      ],
      suggestion: issue.suggestion,
      screenshot: null,
    });

    steps.push({
      title: 'Save and Test',
      description: 'Verify your changes work correctly.',
      instructions: [
        'Save your changes',
        'Visit the page to see the updates',
        'Re-run this SEO Advisor to verify the issue is fixed',
      ],
      screenshot: null,
    });
  }

  return steps;
}

function showGuideModal() {
  const modal = document.getElementById('guideModal');
  modal.classList.remove('hidden');
  renderGuideStep();
  updateGuideProgress();

  document.getElementById('closeGuideBtn').onclick = closeGuideModal;
  document.getElementById('guidePrevBtn').onclick = previousStep;
  document.getElementById('guideNextBtn').onclick = nextStep;

  modal.onclick = (e) => {
    if (e.target === modal) closeGuideModal();
  };
}

function closeGuideModal() {
  document.getElementById('guideModal').classList.add('hidden');
  currentGuide = null;
  currentStep = 0;
}

function previousStep() {
  if (currentStep > 0) {
    currentStep--;
    renderGuideStep();
    updateGuideProgress();
  }
}

function nextStep() {
  if (currentStep < currentGuide.length - 1) {
    currentStep++;
    renderGuideStep();
    updateGuideProgress();
  } else {
    closeGuideModal();
  }
}

function renderGuideStep() {
  const step = currentGuide[currentStep];
  const content = document.getElementById('guideContent');

  let html = `<div class="guide-step-title">${step.title}</div>`;
  html += `<div class="guide-step-description">${step.description}</div>`;

  if (step.screenshot) {
    html += `<div class="guide-screenshot"><img src="${step.screenshot}" alt="${step.title}"></div>`;
  } else {
    html += `<div class="guide-screenshot">Screenshot will be added here</div>`;
  }

  html += `<div class="guide-instructions"><ol>`;
  step.instructions.forEach((instruction) => {
    html += `<li>${instruction}</li>`;
  });
  html += `</ol></div>`;

  if (step.before && step.after) {
    html += `
      <div class="guide-code-block">
        <div class="code-label">Before</div>
        <div class="text-code">${escapeHtml(step.before)}</div>
        <div class="code-label" style="margin-top: 12px;">After</div>
        <div class="text-code">${escapeHtml(step.after)}</div>
      </div>
    `;
  }

  if (step.code) {
    html += `
      <div class="guide-code-block">
        <div class="code-label">Code to paste</div>
        <div class="code-block"><pre><code>${escapeHtml(step.code)}</code></pre></div>
      </div>
    `;
  }

  if (step.suggestion) {
    html += `<div class="guide-step-description" style="margin-top: 16px;"><strong>Tip:</strong> ${step.suggestion}</div>`;
  }

  content.innerHTML = html;
}

function updateGuideProgress() {
  const progress = ((currentStep + 1) / currentGuide.length) * 100;
  document.getElementById('progressFill').style.width = `${progress}%`;
  document.getElementById('progressText').textContent =
    `Step ${currentStep + 1} of ${currentGuide.length}`;

  const prevBtn = document.getElementById('guidePrevBtn');
  const nextBtn = document.getElementById('guideNextBtn');

  prevBtn.disabled = currentStep === 0;

  if (currentStep === currentGuide.length - 1) {
    nextBtn.innerHTML = `
      Done
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <polyline points="20 6 9 17 4 12"></polyline>
      </svg>
    `;
  } else {
    nextBtn.innerHTML = `
      Next
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <polyline points="9 18 15 12 9 6"></polyline>
      </svg>
    `;
  }
}

// ===========================
// UPGRADE / PAYMENT MODAL
// ===========================

function showUpgradeModal(reason) {
  // Remove existing modal if present
  const existingModal = document.getElementById('upgradeModal');
  if (existingModal) existingModal.remove();

  const modal = document.createElement('div');
  modal.className = 'modal-overlay';
  modal.id = 'upgradeModal';

  let title = '';
  let description = '';

  if (reason === 'limit-reached') {
    title = "You've used all your free scans";
    description = 'Upgrade to continue analyzing pages and growing your SEO.';
  } else if (reason === 'auto-fix') {
    title = 'Auto-fix is a Pro feature';
    description =
      'Upgrade to Pro or Team plan to automatically fix SEO issues with one click.';
  }

  modal.innerHTML = `
    <div class="modal-container upgrade-modal">
      <div class="modal-header">
        <h2>${title}</h2>
        <button class="modal-close" id="closeUpgradeModal">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
      </div>
      
      <div class="modal-body">
        <p class="upgrade-description">${description}</p>
        
        <div class="pricing-toggle">
          <button class="toggle-btn active" id="monthlyBtn">Monthly</button>
          <button class="toggle-btn" id="yearlyBtn">Yearly <span class="save-pill">Save 15%</span></button>
        </div>
        
        <div class="pricing-grid" id="pricingGrid">
          <!-- Monthly pricing (default) -->
          <div class="pricing-card">
            <div class="plan-name">Solo</div>
            <div class="plan-price">
              <span class="price-amount" data-monthly="29" data-yearly="319">$29</span>
              <span class="price-period">/month</span>
            </div>
            <div class="plan-yearly-save" style="display: none;">$348/year → Save $29</div>
            <ul class="plan-features">
              <li>50 page scans/month</li>
              <li>Visual step-by-step guides</li>
              <li>Tech stack detection</li>
              <li>All SEO checks</li>
            </ul>
            <button class="btn-plan" data-plan="solo">Upgrade</button>
          </div>
          
          <div class="pricing-card popular">
            <div class="popular-badge">Most Popular</div>
            <div class="plan-name">Pro</div>
            <div class="plan-price">
              <span class="price-amount" data-monthly="60" data-yearly="650">$60</span>
              <span class="price-period">/month</span>
            </div>
            <div class="plan-yearly-save" style="display: none;">$720/year → Save $70</div>
            <ul class="plan-features">
              <li><strong>Unlimited</strong> page scans</li>
              <li>Visual step-by-step guides</li>
              <li>Auto-fix (coming soon)</li>
              <li>Priority support</li>
            </ul>
            <button class="btn-plan btn-plan-primary" data-plan="pro">Upgrade</button>
          </div>
          
          <div class="pricing-card">
            <div class="plan-name">Team</div>
            <div class="plan-price">
              <span class="price-amount" data-monthly="120" data-yearly="1300">$120</span>
              <span class="price-period">/month</span>
            </div>
            <div class="plan-yearly-save" style="display: none;">$1,440/year → Save $140</div>
            <ul class="plan-features">
              <li><strong>Unlimited</strong> page scans</li>
              <li>Up to 3 team members</li>
              <li>Auto-fix (coming soon)</li>
              <li>Dedicated support</li>
            </ul>
            <button class="btn-plan" data-plan="team">Upgrade</button>
          </div>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(modal);

  // Add event listeners
  setTimeout(() => {
    modal.classList.add('show');

    // Close button
    document
      .getElementById('closeUpgradeModal')
      .addEventListener('click', () => {
        modal.remove();
      });

    // Close on overlay click
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.remove();
    });

    // Toggle monthly/yearly
    let isYearly = false;

    document.getElementById('monthlyBtn').addEventListener('click', () => {
      isYearly = false;
      updatePricing();
    });

    document.getElementById('yearlyBtn').addEventListener('click', () => {
      isYearly = true;
      updatePricing();
    });

    function updatePricing() {
      const monthlyBtn = document.getElementById('monthlyBtn');
      const yearlyBtn = document.getElementById('yearlyBtn');

      if (isYearly) {
        monthlyBtn.classList.remove('active');
        yearlyBtn.classList.add('active');
      } else {
        monthlyBtn.classList.add('active');
        yearlyBtn.classList.remove('active');
      }

      document.querySelectorAll('.price-amount').forEach((el) => {
        const monthly = el.getAttribute('data-monthly');
        const yearly = el.getAttribute('data-yearly');
        el.textContent = '$' + (isYearly ? yearly : monthly);
      });

      document.querySelectorAll('.price-period').forEach((el) => {
        el.textContent = isYearly ? '/year' : '/month';
      });

      document.querySelectorAll('.plan-yearly-save').forEach((el) => {
        el.style.display = isYearly ? 'block' : 'none';
      });
    }

    // Plan buttons
    document.querySelectorAll('.btn-plan').forEach((btn) => {
      btn.addEventListener('click', () => {
        const plan = btn.getAttribute('data-plan');
        const period = isYearly ? 'yearly' : 'monthly';
        handleUpgrade(plan, period);
      });
    });
  }, 10);
}

function handleUpgrade(plan, period) {
  // Placeholder - will be replaced with actual payment integration
  console.log(`Upgrading to ${plan} (${period})`);

  // For now, just show alert
  alert(`Redirecting to checkout for ${plan} ${period} plan...`);

  // Close modal
  document.getElementById('upgradeModal').remove();

  // TODO: Open actual checkout URL
  // const checkoutUrl = `https://your-payment-provider.com/checkout/${plan}-${period}`;
  // chrome.tabs.create({ url: checkoutUrl });
}

function handleUpgrade(plan) {
  const checkoutUrl = `https://lemonsqueezy.com/checkout/${plan}`;
  chrome.tabs.create({ url: checkoutUrl });
  document.getElementById('upgradeModal').remove();
}
