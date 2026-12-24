const SITE = "https://splitsheetstudio.com";
const ORGANIZATION_ID = `${SITE}/#organization`;
const SOFTWARE_ID = `${SITE}/#software`;
const DEFAULT_EMAIL = "Contact@blakmarigold.com";

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function absoluteUrl(path) {
  if (!path || path === "/") return `${SITE}/`;
  if (String(path).startsWith("http")) return String(path);
  return `${SITE}${path.startsWith("/") ? path : `/${path}`}`;
}

function organizationNode(email = DEFAULT_EMAIL) {
  return {
    "@type": "Organization",
    "@id": ORGANIZATION_ID,
    name: "Split Sheet Studio",
    legalName: "Blak Marigold Studio",
    url: SITE,
    logo: {
      "@type": "ImageObject",
      url: `${SITE}/split-sheet-studio-logo.png`
    },
    email,
    image: `${SITE}/split-sheet-studio-logo.png`,
    brand: { "@type": "Brand", name: "Blak Marigold Studio" },
    founder: { "@type": "Person", name: "Michael Smith" },
    address: {
      "@type": "PostalAddress",
      streetAddress: "14321 James Buchanan St",
      addressLocality: "Manor",
      addressRegion: "TX",
      postalCode: "78653",
      addressCountry: "US"
    },
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer support",
      email,
      availableLanguage: "English"
    },
    sameAs: ["https://www.blakmarigold.com/"]
  };
}

function softwareApplicationNode() {
  return {
    "@type": "SoftwareApplication",
    "@id": SOFTWARE_ID,
    name: "Split Sheet Studio",
    url: SITE,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web, Windows 10, Windows 11",
    description: "Music split sheet software for the web and, on paid plans, Windows. Record composition and master shares, require totals of 100 percent, collect signatures in the room or by secure email link, and deliver one final PDF.",
    publisher: { "@id": ORGANIZATION_ID },
    brand: { "@type": "Brand", name: "Blak Marigold Studio" },
    offers: {
      "@type": "AggregateOffer",
      lowPrice: "0.00",
      highPrice: "19.00",
      priceCurrency: "USD",
      offerCount: 3,
      availability: "https://schema.org/InStock",
      url: `${SITE}/pricing`,
      description: "Monthly launch prices. Free is $0 for 3 website split sheets sent per month. Creator is $7 per month or $70 per year. Studio is $19 per month or $190 per year. The high price is the monthly Studio price."
    },
    featureList: [
      "Writer, publisher, and master share totals checked at 100 percent",
      "Signatures in the room or by secure email link",
      "Final PDF for every signer",
      "Free web plan with 3 split sheets sent per month",
      "Windows VST3 plugin and standalone app on Creator and Studio"
    ]
  };
}

function websiteNode() {
  return {
    "@type": "WebSite",
    "@id": `${SITE}/#website`,
    name: "Split Sheet Studio",
    url: SITE,
    inLanguage: "en-US",
    publisher: { "@id": ORGANIZATION_ID }
  };
}

function breadcrumbNode(crumbs) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: absoluteUrl(crumb.path)
    }))
  };
}

function faqNode(faqs) {
  return {
    "@type": "FAQPage",
    mainEntity: faqs.map((faq) => ({
      "@type": "Question",
      name: faq.question,
      acceptedAnswer: { "@type": "Answer", text: faq.answer }
    }))
  };
}

function graph(nodes) {
  return { "@context": "https://schema.org", "@graph": nodes.filter(Boolean) };
}

function jsonLdScript(data) {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

function breadcrumbHtml(crumbs) {
  const parts = crumbs.map((crumb, index) => {
    const name = escapeHtml(crumb.name);
    const item = crumb.href
      ? `<a href="${escapeHtml(crumb.href)}">${name}</a>`
      : `<span aria-current="page">${name}</span>`;
    return `${index ? '<span aria-hidden="true">/</span>' : ""}${item}`;
  }).join("");
  return `<nav class="breadcrumbs" aria-label="Breadcrumb">${parts}</nav>`;
}

function faqGridHtml(faqs) {
  return faqs.map((faq) => {
    const link = faq.href && faq.linkLabel
      ? `<a class="text-link" href="${escapeHtml(faq.href)}">${escapeHtml(faq.linkLabel)}</a>`
      : "";
    return `<article><h3>${escapeHtml(faq.question)}</h3><p>${escapeHtml(faq.answer)}</p>${link}</article>`;
  }).join("");
}

const homeFaqs = [
  {
    question: "What does Split Sheet Studio do?",
    answer: "Split Sheet Studio is a web app for writing down who owns a song. On Creator and Studio plans it is also a Windows VST3 plugin and a standalone Windows app. You add the song, enter writer, publisher, and master shares, collect signatures in the room or by a secure email link, and everyone receives the same final PDF."
  },
  {
    question: "Is there a free plan?",
    answer: "Yes. Free includes 3 split sheets sent per month on the website, including remote signature links and the final PDF. The Windows plugin and standalone app are included with Creator and Studio during launch, not with Free."
  },
  {
    question: "What has to total 100 percent?",
    answer: "When the sheet covers songwriting and publishing, writer shares must total 100 percent and publisher shares must total 100 percent. When it covers the master recording, those master shares must total 100 percent too. The app will not send a sheet that misses those totals."
  },
  {
    question: "Can collaborators sign from somewhere else?",
    answer: "Yes. You can email each person a secure link. The sheet stays pending until the required signatures are in, and pending signers get reminder emails a few times. After the last signature, the completed PDF goes to the selected recipients."
  },
  {
    question: "Does this register the song or estimate royalties?",
    answer: "No. The sheet records the ownership you agreed to. It does not register the song with a PRO, The MLC, or the U.S. Copyright Office, and it does not estimate streaming payouts."
  }
];

const pricingFaqs = [
  {
    question: "What is included with the Free plan?",
    answer: "Free includes 3 split sheets sent per month through the Split Sheet Studio website. It includes the browser workflow, remote signature links, and final PDF delivery, but it does not include the VST3 plugin or standalone app downloads."
  },
  {
    question: "What is the difference between Creator and Studio?",
    answer: "Creator includes up to 50 split sheets sent per month for artists, producers, and songwriters. Studio includes unlimited split sheets sent per month for recording studios, engineers, managers, producers, and repeat session teams. Both paid plans include approved collaborator profiles that become reusable only after a collaborator signs."
  },
  {
    question: "Does the Free plan require Stripe checkout?",
    answer: "No. Free users can create an account with email or Google and start from the website. Stripe checkout is only needed when someone upgrades to Creator or Studio."
  },
  {
    question: "Does the VST plugin cost extra?",
    answer: "No. During launch, the Windows VST3 plugin and standalone Windows app are included with both paid packages. You do not need to buy a separate VST license."
  },
  {
    question: "Are there refunds?",
    answer: "No refunds are offered except where required by law. You can cancel future subscription renewals through billing support or the Stripe billing portal."
  },
  {
    question: "Which DAWs can load the Windows VST3 plugin?",
    answer: "The plugin is built for 64-bit Windows DAWs that support VST3 effects, including Studio One, Ableton Live, FL Studio, Cubase, Nuendo, REAPER, Bitwig Studio, Cakewalk Sonar, Mixcraft, Waveform, Reason, Samplitude, and Adobe Audition."
  },
  {
    question: "Do Pro Tools and BandLab support the plugin?",
    answer: "Pro Tools does not natively load VST3 plugins; it requires AAX. BandLab web and mobile tools do not host desktop Windows VST3 plugins, but Cakewalk Sonar on Windows supports VST3 scanning."
  },
  {
    question: "How does this help artists and producers?",
    answer: "Artists, songwriters, and producers can document credits, writer shares, publisher shares, master ownership, collaborator emails, remote approvals, and signed final records before the song leaves the session."
  },
  {
    question: "How does this help a recording studio?",
    answer: "Studios can give clients a repeatable end-of-session paperwork flow: collect ownership details, send secure signature links, track signer status, and deliver a final PDF packet to everyone involved."
  },
  {
    question: "Can split sheets help with sync licensing?",
    answer: "A split sheet does not guarantee a sync placement or clearance, but organized writer, publisher, master, and contributor records can make sync licensing reviews easier for artists, managers, publishers, labels, and music supervisors."
  }
];

const aboutFaqs = [
  {
    question: "Who built Split Sheet Studio?",
    answer: "Michael Smith created Split Sheet Studio under Blak Marigold Studio. It came out of real session paperwork: names, shares, PRO details, and signatures that should be settled before everyone leaves."
  },
  {
    question: "Where was it made?",
    answer: "It was built at Blak Marigold Studio, 14321 James Buchanan St, Manor, TX 78653, a working recording studio in Manor, Texas."
  },
  {
    question: "What does the free plan include?",
    answer: "The Free plan includes 3 split sheets every month on the website. Invited contributors can join and sign with a free account. Creator and Studio add more monthly capacity plus the Windows VST3 plugin and standalone app."
  }
];

function pluginFaqs(email = DEFAULT_EMAIL) {
  return [
    {
      question: "Is the installer signed?",
      answer: "Yes. The Windows installer, VST3 plugin, and standalone app are digitally signed by Blak Marigold Pro LLC. Download the current release from your account."
    },
    {
      question: "Can I upgrade from my account?",
      answer: "Yes. Creator and Studio checkout is available from the account Plans tab and the pricing page."
    },
    {
      question: "Do plugin updates auto-install?",
      answer: "No. The plugin checks for updates and opens the download. The user closes the DAW and runs the installer."
    },
    {
      question: "Which DAWs are supported?",
      answer: "The current download supports 64-bit Windows DAWs that host VST3 effects, including Studio One, Ableton Live, FL Studio, Cubase, Nuendo, REAPER, Bitwig Studio, Cakewalk Sonar, Mixcraft, Waveform, Reason, Samplitude, and Adobe Audition. Pro Tools requires AAX, and BandLab web/mobile do not host desktop VST3 plugins."
    },
    {
      question: "Where do I report issues?",
      answer: `Email ${email} with your DAW, Windows version, and what happened.`
    }
  ];
}

function supportFaqs({ supportEmail = DEFAULT_EMAIL, pluginVersionLabel = "", appUrl = SITE } = {}) {
  return [
    {
      question: "How do I install the Windows plugin?",
      answer: `Download version ${pluginVersionLabel} from the Windows plugin page, run the installer, then restart or rescan your 64-bit Windows DAW. The installer includes the VST3 plugin and standalone app.`,
      href: "/plugin",
      linkLabel: "Open Windows downloads →"
    },
    {
      question: "How do I sign in or recover access?",
      answer: "Create an account in the hosted app, verify your email, and use the same credentials in the plugin. Password reset links are available from the sign-in screen.",
      href: `${appUrl}/forgot-password`,
      linkLabel: "Reset a password →"
    },
    {
      question: "How do remote signatures work?",
      answer: "Select invite-based signing when contributors are in another studio or state. Every signer receives a secure link, pending collaborators get reminder emails a few times until they sign, and the final packet is issued only after all required signatures are complete."
    },
    {
      question: "How do I correct a completed split?",
      answer: "Use the revision link from the completed email. A revision creates a new request and preserves the prior signed record instead of changing it in place."
    },
    {
      question: "How do I find the plugin in my DAW?",
      answer: "Restart the DAW, rescan VST3 plugins, and confirm the standard VST3 folder is enabled. The Windows plugin targets VST3 hosts such as Studio One, Ableton Live, FL Studio, Cubase, Nuendo, REAPER, Bitwig Studio, Cakewalk Sonar, Mixcraft, Waveform, Reason, Samplitude, and Adobe Audition. Pro Tools requires AAX, Logic Pro requires Audio Units, and BandLab web/mobile do not host desktop VST3 plugins."
    },
    {
      question: "How do I get direct help?",
      answer: "Email your Windows version, DAW name and version, Split Sheet Studio version, and a short description of what happened.",
      href: `mailto:${supportEmail}`,
      linkLabel: `${supportEmail} →`
    }
  ];
}

function contactFaqs(email = DEFAULT_EMAIL) {
  return [
    {
      question: "How do I contact Split Sheet Studio?",
      answer: `Email ${email} for setup help, signing questions, downloads, billing, or product feedback. Include your account email when the question is about a live sheet or billing.`,
      href: `mailto:${email}`,
      linkLabel: "Start an email →"
    },
    {
      question: "Is there a phone number?",
      answer: "No phone number is published. Email is the way to reach the studio."
    },
    {
      question: "Where can I send mail?",
      answer: "Michael Smith, Blak Marigold Studio, 14321 James Buchanan St, Manor, TX 78653."
    }
  ];
}

function homeGraph(email) {
  return graph([organizationNode(email), websiteNode(), softwareApplicationNode(), faqNode(homeFaqs)]);
}

function pricingGraph(email) {
  return graph([
    organizationNode(email),
    breadcrumbNode([{ name: "Home", path: "/" }, { name: "Pricing", path: "/pricing" }]),
    softwareApplicationNode(),
    faqNode(pricingFaqs)
  ]);
}

function pluginGraph(email) {
  return graph([
    organizationNode(email),
    breadcrumbNode([{ name: "Home", path: "/" }, { name: "Windows plugin", path: "/plugin" }]),
    softwareApplicationNode(),
    faqNode(pluginFaqs(email))
  ]);
}

function aboutGraph(email) {
  return graph([
    organizationNode(email),
    breadcrumbNode([{ name: "Home", path: "/" }, { name: "About", path: "/about" }]),
    faqNode(aboutFaqs)
  ]);
}

function contactGraph(email) {
  return graph([
    organizationNode(email),
    breadcrumbNode([{ name: "Home", path: "/" }, { name: "Contact", path: "/contact" }]),
    faqNode(contactFaqs(email))
  ]);
}

function supportGraph(options) {
  return graph([
    organizationNode(options.supportEmail),
    breadcrumbNode([{ name: "Home", path: "/" }, { name: "Support", path: "/support" }]),
    faqNode(supportFaqs(options))
  ]);
}

function featuredGraph(email) {
  return graph([
    organizationNode(email),
    breadcrumbNode([{ name: "Home", path: "/" }, { name: "As featured on", path: "/featured" }])
  ]);
}

function blogIndexGraph(email, blogNode) {
  return graph([
    organizationNode(email),
    breadcrumbNode([{ name: "Home", path: "/" }, { name: "Blog", path: "/blog" }]),
    blogNode
  ]);
}

const freeTemplateFaqs = [
  {
    question: "What is included in the free split sheet template PDF?",
    answer: "The printable PDF covers song title and session details, writer and producer fields, roles, PRO and IPI/CAE boxes, publisher details, writer, publisher, and master percentage columns that must total 100 percent when used, signature lines, and a date field."
  },
  {
    question: "Is the free template the same as Split Sheet Studio?",
    answer: "No. The PDF is a blank form you can print or fill by hand. Split Sheet Studio is the web app and Windows VST3 plugin that validates 100 percent totals, collects remote signatures, and delivers one final PDF after everyone signs."
  },
  {
    question: "Do writer, publisher, and master shares each total 100 percent?",
    answer: "Yes for every column you use. Writer and publisher shares each total 100 percent for composition rights. Use the master column only when the sheet also divides the recording, and that column must total 100 percent too."
  },
  {
    question: "Can I create and e-sign split sheets instead of printing?",
    answer: "Yes. Create a free Split Sheet Studio account to send 3 split sheets per month on the website, including remote signature links and final PDF delivery. Creator and Studio add higher volume plus the Windows VST3 plugin."
  }
];

const vstPluginFaqs = [
  {
    question: "Is Split Sheet Studio a VST split sheet plugin?",
    answer: "Yes. On Creator and Studio plans, Split Sheet Studio includes a Windows VST3 plugin that runs inside compatible 64-bit Windows DAWs, plus a standalone Windows app that uses the same hosted account as the website."
  },
  {
    question: "Why capture a DAW split sheet before everyone leaves?",
    answer: "Credits, percentages, PRO details, and signatures are easiest to confirm while the session is still open. Capturing the split in the DAW or web app before people leave reduces follow-up email and conflicting versions later."
  },
  {
    question: "Does the plugin support Mac AU, Mac VST3, or Pro Tools AAX?",
    answer: "No. The current plugin download is Windows VST3 only, with a standalone Windows app included. Pro Tools requires AAX, and Mac Audio Units or Mac VST3 are not supported in the current release."
  },
  {
    question: "What plans include the Windows VST3 plugin?",
    answer: "Free includes 3 website split sheets sent per month and does not include the plugin. Creator includes 50 split sheets sent per month for $7/month or $70/year. Studio includes unlimited split sheets for $19/month or $190/year. Both paid plans include the Windows VST3 plugin and standalone Windows app during launch."
  },
  {
    question: "Can I start with a free printable template instead?",
    answer: "Yes. Download the free split sheet template PDF for paper sessions, then move to the web app or Windows VST3 workflow when you want validated totals, remote signatures, and one final PDF."
  }
];

function freeTemplateGraph(email) {
  return graph([
    organizationNode(email),
    websiteNode(),
    breadcrumbNode([
      { name: "Home", path: "/" },
      { name: "Free split sheet template", path: "/free-split-sheet-template" }
    ]),
    {
      "@type": "WebPage",
      "@id": `${SITE}/free-split-sheet-template#webpage`,
      url: `${SITE}/free-split-sheet-template`,
      name: "Free Music Split Sheet Template",
      description: "Download a free printable music split sheet template covering song info, writers, producers, roles, PRO, IPI/CAE, publishing and master splits totaling 100 percent, signatures, and date.",
      isPartOf: { "@id": `${SITE}/#website` },
      about: { "@id": ORGANIZATION_ID },
      primaryImageOfPage: `${SITE}/vst-contributors.png`
    },
    {
      "@type": "DigitalDocument",
      "@id": `${SITE}/free-split-sheet-template.pdf#document`,
      name: "Free Music Split Sheet Template PDF",
      encodingFormat: "application/pdf",
      url: `${SITE}/free-split-sheet-template.pdf`,
      description: "Blank printable music split sheet template from Split Sheet Studio."
    },
    faqNode(freeTemplateFaqs)
  ]);
}

function vstPluginLandingGraph(email) {
  return graph([
    organizationNode(email),
    breadcrumbNode([
      { name: "Home", path: "/" },
      { name: "VST split sheet plugin", path: "/vst-split-sheet-plugin" }
    ]),
    softwareApplicationNode(),
    faqNode(vstPluginFaqs)
  ]);
}

const appComparisonFaqs = [
  {
    question: "What is the best split sheet app?",
    answer: "The best split sheet app depends on your workflow. Mobile writing apps suit writers who want lyrics and worktapes with their splits, while generic e-signature tools only handle signing. Split Sheet Studio is built for producers, songwriters, and studios that want composition and master splits validated to 100 percent, remote or in-room signatures, and a final PDF for everyone, with a Windows VST3 plugin on paid plans."
  },
  {
    question: "Is there a free split sheet app?",
    answer: "Yes. Split Sheet Studio has a free web plan with 3 split sheets sent per month, including secure remote signature links and final PDF delivery. SongSplits says it is free for music creators, and SplitChord and SplitSheet list free plans with limits on their own sites."
  },
  {
    question: "What are the best split sheet app alternatives?",
    answer: "Common alternatives are printable paper or PDF templates, spreadsheets, generic e-signature tools such as Docusign or Dropbox Sign, and other music split sheet apps such as SongSplits, SplitSheet, and SplitChord. Templates and spreadsheets are simple but leave signature collection and checking to you."
  },
  {
    question: "Can I use Docusign or Dropbox Sign for a split sheet?",
    answer: "Yes, you can upload a split sheet PDF and collect signatures with a generic e-signature tool. Those tools are not built for music, so you prepare the split sheet and check that the shares total 100 percent yourself."
  },
  {
    question: "Does Split Sheet Studio work inside my DAW?",
    answer: "The Windows VST3 plugin works in 64-bit Windows DAWs that host VST3 effects, such as Studio One, Ableton Live, FL Studio, Cubase, REAPER, and Cakewalk Sonar. It is included with Creator and Studio. Pro Tools requires AAX and Logic Pro uses Audio Units, so those users can use the Split Sheet Studio web app."
  },
  {
    question: "Do my collaborators need to pay to sign?",
    answer: "No. Invited contributors can use a free Split Sheet Studio account with the invitation email to review and sign."
  },
  {
    question: "Does a split sheet app register my song?",
    answer: "No. Split Sheet Studio records the ownership you agreed to. Registration with a PRO, The MLC, or the U.S. Copyright Office is a separate step."
  }
];

const remoteSigningFaqs = [
  {
    question: "How do I sign split sheets online?",
    answer: "Agree on the shares, send every contributor the same version to review, collect each required signature electronically, and deliver the completed copy to everyone. With Split Sheet Studio, each contributor receives a secure email link, reviews the sheet, confirms, and signs, and the final PDF is delivered after the last signature."
  },
  {
    question: "Can collaborators sign a split sheet from another state or country?",
    answer: "Yes. Split Sheet Studio supports invite-based signing for contributors in another studio, city, or state, and signers only need a device with internet access, an email account, and software that opens PDFs."
  },
  {
    question: "Do signers need a paid plan to sign remotely?",
    answer: "No. Invited contributors can use a free Split Sheet Studio account with the invitation email to review and sign. No payment is required to sign."
  },
  {
    question: "What happens if a collaborator does not sign?",
    answer: "The sheet stays pending until every required signature is in, and pending signers get reminder emails a few times until they sign. The final PDF is not issued until all required signatures are complete."
  },
  {
    question: "What if my signing link expired?",
    answer: "Ask the split sheet creator to resend the invitation and use the new link. An expired link does not mean the document was cancelled or completed."
  },
  {
    question: "Can I change a split after it is signed?",
    answer: "A completed record is not edited in place. The requester can use the revision link from the completed email to create a new request for everyone to review and sign, and the earlier signed record is preserved."
  },
  {
    question: "Is a digitally signed split sheet legally binding?",
    answer: "The federal E-SIGN Act generally prevents a covered agreement from being rejected solely because it is electronic, but validity depends on applicable law and the facts. This is not legal advice."
  },
  {
    question: "Can I sign remotely from inside my DAW?",
    answer: "On Creator and Studio plans, the Windows VST3 plugin and standalone app connect to the same hosted account and remote signing system as the web app, so you can create a split sheet and send remote signature links from a compatible Windows DAW."
  }
];

function appComparisonGraph(email) {
  return graph([
    organizationNode(email),
    websiteNode(),
    breadcrumbNode([
      { name: "Home", path: "/" },
      { name: "Split sheet app comparison", path: "/split-sheet-app-comparison" }
    ]),
    {
      "@type": "WebPage",
      "@id": `${SITE}/split-sheet-app-comparison#webpage`,
      url: `${SITE}/split-sheet-app-comparison`,
      name: "Split Sheet App Comparison and Best Split Sheet App Guide",
      description: "Compare the best split sheet app options, from paper templates and generic e-sign tools to music split sheet apps, and see how Split Sheet Studio fits.",
      isPartOf: { "@id": `${SITE}/#website` },
      about: { "@id": ORGANIZATION_ID },
      primaryImageOfPage: `${SITE}/vst-contributors.png`
    },
    softwareApplicationNode(),
    faqNode(appComparisonFaqs)
  ]);
}

function remoteSigningGraph(email) {
  return graph([
    organizationNode(email),
    websiteNode(),
    breadcrumbNode([
      { name: "Home", path: "/" },
      { name: "Remote split sheet signing", path: "/remote-split-sheet-signing" }
    ]),
    {
      "@type": "WebPage",
      "@id": `${SITE}/remote-split-sheet-signing#webpage`,
      url: `${SITE}/remote-split-sheet-signing`,
      name: "Remote Music Split Sheet Signing and How to Sign Online",
      description: "Learn how remote music split sheet signing works, compare ways to sign split sheets online, and see how Split Sheet Studio collects signatures and a final PDF.",
      isPartOf: { "@id": `${SITE}/#website` },
      about: { "@id": ORGANIZATION_ID },
      primaryImageOfPage: `${SITE}/vst-review-send.png`
    },
    softwareApplicationNode(),
    faqNode(remoteSigningFaqs)
  ]);
}

module.exports = {
  SITE,
  aboutFaqs,
  aboutGraph,
  appComparisonFaqs,
  appComparisonGraph,
  blogIndexGraph,
  breadcrumbHtml,
  breadcrumbNode,
  contactFaqs,
  contactGraph,
  faqGridHtml,
  faqNode,
  featuredGraph,
  freeTemplateFaqs,
  freeTemplateGraph,
  homeFaqs,
  homeGraph,
  jsonLdScript,
  organizationNode,
  pluginFaqs,
  pluginGraph,
  pricingFaqs,
  pricingGraph,
  remoteSigningFaqs,
  remoteSigningGraph,
  softwareApplicationNode,
  supportFaqs,
  supportGraph,
  vstPluginFaqs,
  vstPluginLandingGraph,
  websiteNode
};
