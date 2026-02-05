console.log('Side panel loaded');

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
  analyzeCurrentPage();
});

// Clear results function
function clearResults() {
  document.getElementById('results').classList.add('hidden');
  document.getElementById('loading').classList.add('hidden');
  document.getElementById('notShopify').classList.remove('hidden');

  // Clear storage
  chrome.storage.local.remove('currentPageData', () => {
    console.log('Cleared stored data');
  });

  showAnalyzePrompt();
}

function showAnalyzePrompt() {
  document.getElementById('results').classList.add('hidden');
  document.getElementById('loading').classList.add('hidden');
  document.getElementById('notShopify').classList.remove('hidden');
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

      // Wait a bit for script to load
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

        // Auto-refresh the page and retry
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

  // Domain display
  const domainSection = document.createElement('div');
  domainSection.className = 'domain-section';

  const domainText = document.createElement('div');
  domainText.className = 'domain-text';
  domainText.textContent = data.domain;
  domainSection.appendChild(domainText);

  // Tech stack button with tooltip
  const techButton = document.createElement('button');
  techButton.className = 'tech-button';
  techButton.innerHTML = `
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <circle cx="12" cy="12" r="10"></circle>
      <line x1="2" y1="12" x2="22" y2="12"></line>
      <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path>
    </svg>
  `;

  // Create tooltip
  const tooltip = document.createElement('div');
  tooltip.className = 'tech-tooltip hidden';

  let tooltipContent = '<div class="tech-tooltip-header">Tech Stack</div>';

  // Platform
  if (data.platform) {
    tooltipContent += `
      <div class="tech-section">
        <div class="tech-section-title">Platform</div>
        <div class="tech-item">${data.platform}</div>
      </div>
    `;
  }

  // Theme
  if (data.techStack?.theme) {
    tooltipContent += `
      <div class="tech-section">
        <div class="tech-section-title">Theme</div>
        <div class="tech-item">${data.techStack.theme}</div>
      </div>
    `;
  }

  // Plugins
  if (data.techStack?.plugins && data.techStack.plugins.length > 0) {
    tooltipContent += `
      <div class="tech-section">
        <div class="tech-section-title">Apps/Plugins</div>
        ${data.techStack.plugins.map((plugin) => `<div class="tech-item">${plugin}</div>`).join('')}
      </div>
    `;
  }

  // Analytics
  if (data.techStack?.analytics && data.techStack.analytics.length > 0) {
    tooltipContent += `
      <div class="tech-section">
        <div class="tech-section-title">Analytics</div>
        ${data.techStack.analytics.map((tool) => `<div class="tech-item">${tool}</div>`).join('')}
      </div>
    `;
  }

  // Payment Processors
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

  // Toggle tooltip on click
  techButton.addEventListener('click', (e) => {
    e.stopPropagation();
    tooltip.classList.toggle('hidden');
  });

  // Hide tooltip when clicking outside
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

  // Title
  const title = document.createElement('div');
  title.className = 'issue-title';
  title.textContent = issue.title;
  card.appendChild(title);

  // Business Impact (Why this matters)
  const whyMatters = document.createElement('div');
  whyMatters.className = 'issue-why';
  whyMatters.innerHTML = `<strong>Why this matters:</strong> ${issue.businessImpact}`;
  card.appendChild(whyMatters);

  // Actions Container
  const actionsContainer = document.createElement('div');
  actionsContainer.className = 'issue-actions';

  // ACTION 1: Auto-Fix (if available)
  if (issue.autoFixAvailable) {
    const autoFixBtn = document.createElement('button');
    autoFixBtn.className = 'action-btn action-primary';
    autoFixBtn.innerHTML = `
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <polyline points="20 6 9 17 4 12"></polyline>
      </svg>
      <div>
        <div class="action-title">Fix Automatically</div>
        <div class="action-subtitle">Recommended • Takes 5 seconds</div>
      </div>
    `;
    autoFixBtn.onclick = () => handleAutoFix(issue);
    actionsContainer.appendChild(autoFixBtn);
  }

  // ACTION 2: Show Me How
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

  // ACTION 3: Technical Details (Collapsed)
  const manualToggle = document.createElement('button');
  manualToggle.className = 'manual-toggle';
  manualToggle.textContent = 'Show technical details ▼';
  manualToggle.onclick = (e) => toggleManualInstructions(e.target);
  actionsContainer.appendChild(manualToggle);

  const manualContent = document.createElement('div');
  manualContent.className = 'manual-content hidden';

  // Build manual content section by section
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

  // Before/After Section
  if (issue.before && issue.after) {
    const beforeAfterContainer = document.createElement('div');
    beforeAfterContainer.className = 'before-after-container';

    // Before block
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

    // After block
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

  // Code Block Section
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
    button.innerHTML = 'Hide technical details ▲';
  } else {
    manualContent.classList.add('hidden');
    button.innerHTML = 'Show technical details ▼';
  }
}

function handleAutoFix(issue) {
  alert(
    'Auto-fix coming in MODE 2! This will connect to Shopify API and fix automatically.',
  );
  // TODO: Implement Shopify API integration
}

function handleShowGuide(issue) {
  alert('Visual guide coming soon! This will show step-by-step screenshots.');
  // TODO: Implement guide modal with screenshots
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
  // Remove HTML entities
  const textarea = document.createElement('textarea');
  textarea.innerHTML = text;
  const cleanText = textarea.value;

  navigator.clipboard
    .writeText(cleanText)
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
      alert('Failed to copy. Please try again.');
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
