const signupUrl = "https://app.splitsheetstudio.com/signup";

const author = {
  name: "Michael Smith",
  jobTitle: "Lead Engineer",
  organization: "Blak Marigold Studio"
};

module.exports = [
  {
    slug: "music-split-sheet-template",
    author,
    showFieldGuide: false,
    showStudioSpotlight: false,
    showPluginCta: false,
    scopeNote: "General paperwork guidance for a U.S. session. The filled sheet uses fictional people and a fictional payment. It is not a share you should copy, and it is not legal advice.",
    relatedArticles: [
      ["Read the full music split sheet guide", "what-is-a-split-sheet-in-music"],
      ["Make a songwriter split sheet step by step", "how-to-make-a-songwriter-split-sheet"],
      ["See writer share and publisher share", "songwriting-splits-writer-share-publisher-share"]
    ],
    cta: {
      title: "Fill the template and send it for signatures",
      description: "The free web plan includes 3 split sheets sent each month, checks that the required totals equal 100 percent, and delivers one PDF after everyone signs.",
      label: "Create a free split sheet →",
      href: signupUrl
    },
    title: "Music Split Sheet Template, What to Include and How to Fill It",
    excerpt: "The fields a song split sheet template should carry, a filled example with the math shown, and what to leave off before anyone signs.",
    category: "Split Sheets",
    publishedAt: "2026-12-07",
    seoTitle: "Music Split Sheet Template, Fields and a Filled Example",
    metaDescription: "A music split sheet template for songwriters, with the fields to fill, a worked example, and how writer and publisher shares both reach 100 percent.",
    primaryKeyword: "split sheet template",
    secondaryKeywords: ["music split sheet template", "song split sheet template", "songwriter split sheet template", "split sheet generator", "split sheet agreement"],
    definition: "A music split sheet template is a blank record of who wrote a song and what share of the composition each person owns. Fill it while everyone is still around, check that the shares total 100 percent, and have each writer sign the same version.",
    takeaway: "A template only works if every writer signs the same numbers. A tidy blank form that nobody signs is still a blank form.",
    sections: [
      {
        id: "what-a-template-is",
        title: "What a split sheet template is for",
        html: `<p>A song split sheet template is the form you fill when the writing is done and the ownership is still only a conversation. A songwriter split sheet template is that same blank form. It names the song, the writers, and the percentage of the composition each writer owns. Once it is filled and signed, you have a song split sheet. That is the whole job.</p><p>It is not a copyright registration, a PRO registration, or a guess at what a stream will pay. It is also not a producer agreement. If you want the broader definition first, read <a href="/blog/what-is-a-split-sheet-in-music">what a music split sheet is</a>. If you want the session steps, use <a href="/blog/how-to-make-a-songwriter-split-sheet">how to make a songwriter split sheet</a>. This page is the field list and a filled example. If you want a blank printable PDF for the room, download the <a href="/free-split-sheet-template">free music split sheet template</a>.</p><p>People also search for a split sheet generator, a split sheet maker, or split sheet software. Those phrases usually mean "something that fills this template and keeps one copy." A spreadsheet can be that something. So can a web app. The form underneath is the same.</p>`
      },
      {
        id: "fields",
        title: "Fields worth keeping on the template",
        html: `<p>Keep the fields a stranger could read six months later without calling the group chat. Split Sheet Studio asks for this set. A paper template should carry the same facts, even if you leave a box blank.</p><div class="blog-table-wrap" role="region" aria-label="Fields on a music split sheet template" tabindex="0"><table><caption>Fields on a music split sheet template</caption><thead><tr><th scope="col">Field</th><th scope="col">What to write</th><th scope="col">If you do not know it yet</th></tr></thead><tbody><tr><th scope="row">Song title and alternate title</th><td>The title you will actually release, plus a working title if you used one.</td><td>Use the working title and update the sheet before you register the song.</td></tr><tr><th scope="row">Date and where you worked</th><td>The day you agreed the shares, and the studio or "remote."</td><td>Use the day of the conversation, not a guessed session date.</td></tr><tr><th scope="row">Rights this sheet covers</th><td>Songwriting and publishing, the master recording, or both.</td><td>Start with the composition. Add the master only if this sheet is also dividing the recording.</td></tr><tr><th scope="row">ISWC and ISRC</th><td>The work code and the recording code, when they exist.</td><td>Leave them blank. Do not invent a code.</td></tr><tr><th scope="row">Each writer</th><td>Legal name, role, email, phone, address, PRO, IPI, publisher name, and publisher IPI.</td><td>Leave the unknown box blank. A wrong IPI is worse than an empty one.</td></tr><tr><th scope="row">Shares</th><td>Writer share and publisher share. Master share only if this sheet covers the recording.</td><td>Do not send the sheet. An open number is a draft, not a signature.</td></tr><tr><th scope="row">Notes</th><td>A sample, an interpolation, or anything this sheet does not settle.</td><td>Write "not discussed" rather than leaving a silent gap.</td></tr></tbody></table></div><p>If you send signature links, you still need each person's email and the shares before the link goes out. On the link, that person adds their own legal name, role, phone, address, PRO, IPI, and publisher details, then signs. They confirm the percentages. They do not change the shares on that page. If a number is wrong, fix the sheet and send it again.</p>`
      },
      {
        id: "filled-example",
        title: "A filled song split sheet template",
        html: `<p>This example is invented so the arithmetic is easy to see. It is not a recommended split.</p><div class="blog-example"><h3>Song: Late Checkout</h3><p>Priya Shah and Chris Adeyemi finish a song on March 3, 2026. Both write. Both self publish. They agree Priya owns 60 percent of the composition and Chris owns 40 percent. The sheet covers songwriting and publishing only. The recording is a separate conversation.</p><div class="blog-table-wrap" role="region" aria-label="Filled fictional split sheet for Late Checkout" tabindex="0"><table><caption>Filled fictional split sheet for Late Checkout</caption><thead><tr><th scope="col">Writer</th><th scope="col">PRO</th><th scope="col">Publisher</th><th scope="col">Writer share</th><th scope="col">Publisher share</th></tr></thead><tbody><tr><th scope="row">Priya Shah</th><td>ASCAP</td><td>Self published</td><td>60%</td><td>60%</td></tr><tr><th scope="row">Chris Adeyemi</th><td>BMI</td><td>Self published</td><td>40%</td><td>40%</td></tr><tr><th scope="row">Total</th><td></td><td></td><td>100%</td><td>100%</td></tr></tbody></table></div><p>Their IPI numbers are "on file" in this story. A real sheet uses the number each writer was actually issued, or it leaves the box empty.</p></div><p>Later, a publishing statement shows $500 for this composition. The sheet says how to divide that one payment.</p><ul><li>Priya: 500 times 0.60 = $300.</li><li>Chris: 500 times 0.40 = $200.</li><li>300 plus 200 = 500.</li></ul><p>That math is only for this composition payment. It does not include master money, a producer fee, or a distributor cut. Those live in other agreements. The <a href="https://www.copyright.gov/engage/musicians/">U.S. Copyright Office explains why the song and the recording are different works</a>.</p>`
      },
      {
        id: "two-columns",
        title: "Why the template has two columns that each total 100 percent",
        html: `<p>Writer share and publisher share are not two songs. They are two columns on one composition. Each column has to account for the whole song, so each one totals 100 percent.</p><p>When a writer self publishes, the two numbers usually match. Priya's 60 and 60 means she owns 60 percent of the song and administers that same 60 percent. It does not mean she owns 120 percent of anything.</p><p>If a publisher administers Chris's share, his publisher name becomes that company. His publisher share is still his 40, unless a contract he actually signed says something else. Do not add the publisher as an extra person with another 40 on top. That pushes the column past 100 percent, and the song no longer has one clear owner list.</p><p>Some PRO forms show the same idea on a different scale. Read <a href="/blog/songwriting-splits-writer-share-publisher-share">writer share and publisher share</a> before you copy these boxes into a registration. The template is the agreement. The registration form is a translation of it.</p>`
      },
      {
        id: "leave-off",
        title: "What to leave off the template",
        html: `<p>The template gets worse when it tries to hold every deal in the session. Leave these off the songwriter columns, and put them in the document that actually defines them.</p><ul><li><strong>Producer points and fees.</strong> A point on the recording is not a writing share. See <a href="/blog/producer-splits-explained">how a producer split sheet is different</a> and <a href="/blog/producer-agreement-vs-split-sheet">what belongs in a producer agreement instead</a>.</li><li><strong>Beat license limits.</strong> A leased beat can restrict streams, sync, or ownership. Store the license next to the sheet. <a href="/blog/producer-splits-for-beats">Producer splits for beats</a> walks through that case.</li><li><strong>A sample or an interpolation treated as cleared.</strong> Name it in the notes and mark it pending. <a href="/blog/interpolation-vs-sample-split-sheet">Interpolation and sampling</a> covers who you may still need to ask.</li><li><strong>Master ownership, unless you meant to divide the recording.</strong> If the sheet is composition only, leave the master line off. Mixing the two pies is how a 40 percent writing share gets retold later as 40 percent of the master.</li></ul><p>A longer collaboration agreement can still be useful. The signed split sheet agreement records the shares you agreed. It does not replace the wider contract. The <a href="/blog/songwriter-collaboration-agreement-checklist">collaboration agreement checklist</a> is the wider list.</p>`
      },
      {
        id: "generator",
        title: "When a split sheet generator helps",
        html: `<p>A blank template fails in a boring way. Someone emails version three, someone else signs version two, and the shares in the group chat say something else. A split sheet generator, or any split sheet software worth using, is there to stop that. It is not a fancier piece of paper.</p><p>The useful checks are simple. The required totals equal 100 percent, or the sheet does not send. Every writer gets the same link. The final PDF goes out only after the required signatures are in. Pending signers get a reminder a few times. If you later correct a share, the old signed PDF stays, and a new request starts.</p><p>Split Sheet Studio does those checks on the website. The free plan includes 3 split sheets sent per month. During launch, Creator is $7 per month and Studio is $19 per month. Paid plans also include the Windows VST3 plugin and the standalone Windows app. Compare them on the <a href="/pricing">pricing page</a>. The app does not register the song, and it does not estimate royalties.</p><aside class="blog-takeaway"><strong>Free plan</strong><span>Send the template instead of attaching another PDF. The free plan covers 3 sent split sheets a month, with remote signatures and one final PDF. <a href="${signupUrl}">Create a free account and send your first split sheet →</a></span></aside><p>A spreadsheet is still fine if you keep one file, the shares add up, and every writer signs that file. The failure mode is five versions and no signature.</p>`
      },
      {
        id: "fill-order",
        title: "Fill the template in this order",
        html: `<ol><li>Write the title, the date, and whether the sheet covers the song, the master, or both.</li><li>List every person who wrote lyrics or melody. Use legal names. You need at least two people on the sheet.</li><li>Say the shares out loud before you type them. Equal is allowed. So is any other split you all accept. There is no standard percentage.</li><li>Fill writer share and publisher share. If you included the master, fill that column too. Each column you are using has to total 100 percent.</li><li>Mark unknown PRO or IPI details as unknown. Do not borrow a number from another song.</li><li>Note anything the sheet does not settle, then sign in the room or send links.</li><li>Keep the signed PDF with the session files. Use those names and numbers when you register. Do not register a different split from memory.</li></ol><p>For three writers who want an even split, 33.33 plus 33.33 plus 33.33 is 99.99, not 100. The <a href="/blog/how-to-make-a-songwriter-split-sheet">songwriter how to</a> shows where the last hundredth goes. In the app, "Set equal splits for all" puts that leftover hundredth on the last person so the total lands on 100.</p>`
      },
      {
        id: "before-you-sign",
        title: "Read it once before anyone signs",
        html: `<ul><li>The names are legal names, not only stage names.</li><li>The shares match what you just said out loud.</li><li>The publisher column is the same song, not a second song.</li><li>The master line is empty unless you meant to divide the recording.</li><li>A sample or interpolation is named in the notes if one is in the song.</li><li>Every writer can see this version, not an older export.</li></ul><p>A signed writing matters when ownership actually moves. The <a href="https://www.copyright.gov/title17/92chap2.html#204">Copyright Office points to the signed writing rule for transfers</a>. A split sheet can be that record for the shares you agreed. It still may not cover fees, credits, or every future license. If the money or the disagreement is serious, talk with a music lawyer before you treat the form as the whole deal.</p><aside class="blog-takeaway"><strong>One version</strong><span>Put the agreed shares in Split Sheet Studio, send the links, and keep the PDF everyone signed. <a href="${signupUrl}">Create a free account and send your first split sheet →</a></span></aside>`
      }
    ],
    faqs: [
      { question: "What is a music split sheet template?", answer: "It is a blank record of the song title, the writers, and the composition shares they agree to own. You fill it and sign it. The blank form by itself does not set ownership." },
      { question: "Do writer shares and publisher shares both have to total 100 percent?", answer: "Yes, when the sheet covers songwriting and publishing. Each column accounts for the whole composition. Two matching numbers, such as 60 and 60 for a self published writer, describe one share, not two." },
      { question: "Can I use a spreadsheet instead of split sheet software?", answer: "Yes, if you keep a single file, the shares total 100 percent, and every writer signs that file. Software helps when you want the total checked and the same version sent for signature." },
      { question: "Does the template register my song?", answer: "No. A signed split sheet is the record you register from. You, your publisher, or your administrator still have to file with your PRO, The MLC, or the Copyright Office." },
      { question: "What should stay off a songwriter split sheet?", answer: "Producer points, upfront fees, beat license limits, and uncleared samples belong in their own notes or agreements. Master ownership belongs on the sheet only when you are actually dividing the recording." }
    ],
    sources: ["copyrightMusicians", "copyrightRegistration", "copyrightTransfers", "musicianIncome"]
  },
  {
    slug: "how-to-make-a-songwriter-split-sheet",
    author,
    showFieldGuide: false,
    showStudioSpotlight: false,
    showPluginCta: false,
    scopeNote: "General steps for writers in a U.S. session. The three writer example is fictional and is not a suggested rate. This is not legal advice about what anyone should own.",
    relatedArticles: [
      ["Start from a music split sheet template", "music-split-sheet-template"],
      ["Read the complete split sheet guide", "what-is-a-split-sheet-in-music"],
      ["Collect a signature from another city", "remote-collaboration-split-sheets"]
    ],
    cta: {
      title: "Make the sheet before the session breaks up",
      description: "Create a free account, enter the writers and the shares, and send signature links. The free plan includes 3 sent split sheets a month.",
      label: "Create a free split sheet →",
      href: signupUrl
    },
    title: "How to Make a Songwriter Split Sheet Before the Session Ends",
    excerpt: "A practical way to make a songwriter split sheet: who to list, how even splits round to 100 percent, and how to get the same version signed.",
    category: "Split Sheets",
    publishedAt: "2026-12-07",
    seoTitle: "How to Make a Songwriter Split Sheet, Step by Step",
    metaDescription: "Learn how to make a songwriter split sheet, agree the shares, and get a music split sheet signed before the session ends. Includes a three writer example.",
    primaryKeyword: "songwriter split sheet",
    secondaryKeywords: ["music split sheet", "song split sheet", "split sheet software", "split sheet maker"],
    definition: "A songwriter split sheet is the written record of who wrote a song and what percentage of the composition each writer owns. You make one by naming the writers, agreeing the shares, checking that they total 100 percent, and signing that version before people leave.",
    takeaway: "Decide the shares while everyone can still hear the song. Memory is a bad filing cabinet.",
    sections: [
      {
        id: "what-it-covers",
        title: "What a songwriter split sheet covers",
        html: `<p>A songwriter split sheet is a music split sheet aimed at the people who wrote the composition: the lyrics, the melody, and any other writing you agreed counts. It is the song split sheet for those writers. It answers one question. Who owns this song, and for what percentage?</p><p>The longer guide to <a href="/blog/what-is-a-split-sheet-in-music">what a music split sheet is</a> covers the idea, a studio story, and the difference between the song and the recording. This page is the how to. The <a href="/blog/music-split-sheet-template">template page</a> is the field list if you want every box in one table.</p><p>A few people in the room are not writers unless they wrote something and you agreed they own a share. A featured vocal, a mix, and a producer credit can all be real work and still not be composition ownership. Say which one you mean before you type a number.</p>`
      },
      {
        id: "when",
        title: "When to make it",
        html: `<p>Make it before you leave, before a manager gets the demo, and before anyone registers the song. The percentages are easiest to remember when the chorus is still in the room.</p><p>If you cannot agree, do not invent a total so the form looks finished. Write down the open question and who is going to settle it. A signed sheet with a guessed number is harder to undo than a draft. The <a href="https://www.copyright.gov/engage/musicians/">Copyright Office's musician guide</a> is a plain starting point for why the composition and the recording get written down separately.</p>`
      },
      {
        id: "steps",
        title: "How to make one",
        html: `<ol><li><strong>Name the song.</strong> Title, date, and where you worked. Add the working title if the final title came later.</li><li><strong>List the writers.</strong> Every person who wrote lyrics or melody. Legal names. At least two people. A song with one writer still needs a record, but the sheet in Split Sheet Studio is built for two or more contributors.</li><li><strong>Agree the shares out loud.</strong> Equal is fine. So is any other split you all accept. There is no standard songwriter percentage hiding in the form.</li><li><strong>Enter both columns.</strong> Writer share totals 100 percent. Publisher share totals 100 percent. If each writer self publishes, the columns usually match. The <a href="/blog/songwriting-splits-writer-share-publisher-share">writer and publisher guide</a> shows how a PRO form can display that differently.</li><li><strong>Add PRO and IPI only when you know them.</strong> An empty box is allowed. A borrowed number is not.</li><li><strong>Note what this sheet does not settle.</strong> A fee, a beat license, a sample, or master ownership that you did not divide here.</li><li><strong>Sign the same version.</strong> In the room, or from a link. Each writer should see the percentages, not a summary from a text message.</li><li><strong>Save the PDF with the song.</strong> Register from this sheet later. Do not rebuild the split from memory at midnight before a distributor upload.</li></ol>`
      },
      {
        id: "three-writers",
        title: "Three writers and the leftover hundredth",
        html: `<p>Even splits feel obvious until the decimals show up. This example is fictional. The song is "Paper Lanterns." Noa, Ellis, and Sam want the composition split evenly, and each of them self publishes.</p><p>One third is 33.333... percent. Money and the share boxes use two decimal places, so 33.33 is the starting figure.</p><ul><li>33.33 plus 33.33 plus 33.33 = 99.99.</li><li>The sheet is short by 0.01.</li><li>Put that hundredth on the last writer: 33.33, 33.33, and 33.34.</li><li>33.33 plus 33.33 plus 33.34 = 100.00.</li></ul><p>The publisher column uses the same three numbers when each writer self publishes. You now have two columns, and each one totals 100. You do not have 200 percent of a song.</p><div class="blog-example"><h3>If $900 shows up for the composition</h3><ul><li>Noa: 900 times 0.3333 = $299.97.</li><li>Ellis: 900 times 0.3333 = $299.97.</li><li>Sam: 900 times 0.3334 = $300.06.</li><li>299.97 plus 299.97 plus 300.06 = $900.00.</li></ul><p>Sam is not "getting a better deal." Sam is holding the rounding so the shares add up. Say that out loud when you fill the sheet, and swap who holds the hundredth if the group cares. The difference on $900 is nine cents.</p></div><p>In Split Sheet Studio, "Set equal splits for all" does this adjustment. It divides 100 by the number of people, rounds to two decimals, and puts the leftover on the last contributor so the total is exactly 100. You can still type any other split you agreed to. The app will not send the sheet if a column you are using misses 100.</p>`
      },
      {
        id: "another-city",
        title: "When a co writer is in another city",
        html: `<p>You do not need everyone in the same room. You do need an email for each writer, and you need the shares agreed before you send anything.</p><p>Send a signature link. The writer opens it, fills in the personal details that were still blank, reads the percentages, and signs. The sheet stays open until every required signature is in. Pending writers get a reminder a few times. After the last signature, the same PDF goes to the people you selected.</p><p>They are confirming the split, not renegotiating it on the form. If Ellis thinks 33.33 is wrong, stop and make a new version everyone has actually discussed. <a href="/blog/remote-collaboration-split-sheets">Remote split sheets</a> covers the back and forth in more detail.</p><aside class="blog-takeaway"><strong>Free plan</strong><span>Three writers, three links, one PDF. The free web plan includes 3 sent split sheets a month. <a href="${signupUrl}">Create a free account and send your first split sheet →</a></span></aside>`
      },
      {
        id: "software",
        title: "What split sheet software does, and what it does not do",
        html: `<p>A split sheet maker and split sheet software are names for the same job as the paper sheet, with the total checked for you. Write the shares down and get them signed.</p><p>Split Sheet Studio will not send a sheet when the writer total, the publisher total, or the master total you selected is anything other than 100 percent. It keeps one version in front of every writer. It does not decide what a fair split is. You type the numbers.</p><p>It also does not do the steps that come after the signature.</p><ul><li>It does not register the song with your PRO or with The MLC. The <a href="/blog/the-mlc-mechanical-royalties-guide">MLC guide</a> is that later step.</li><li>It does not estimate what a stream will pay. <a href="/blog/how-much-does-spotify-pay-per-stream-2027">How streaming payouts actually get divided</a> is a different question, and the signed shares are an input to it, not the payout.</li><li>It does not replace a producer agreement, a beat license, or a full collaboration contract.</li></ul><p>The free plan is the website: 3 split sheets sent per month, signature links, and the PDF. Creator and Studio, $7 and $19 per month during launch, add higher limits and the Windows plugin. The <a href="/pricing">pricing page</a> has the rest of the comparison. One credit is used when you first send a sheet, including while signatures are still pending.</p>`
      },
      {
        id: "after-signing",
        title: "After the signatures",
        html: `<p>Store the PDF with the audio. Send it to every writer if they do not already have it. When you register, use the same legal names, the same shares, and the same "unknown" boxes. A registration that remembers the night differently will fight this sheet later.</p><p>If a share was wrong, do not edit the signed PDF quietly. Agree the change, then sign a new version. Split Sheet Studio keeps the earlier signed record and starts a new request, so the old agreement is still there to look at.</p><p>Ownership that is transferred, not just discussed, generally needs a signed writing. That is the point of doing this before the group chat goes quiet. It is still general information. A lawyer is the right call when a catalog or a real dispute is on the line.</p>`
      },
      {
        id: "mistakes",
        title: "Mistakes that make you redo the sheet",
        html: `<ul><li>A writer who left early is missing, and the shares still total 100 without them.</li><li>The total is 99 or 110 because someone used round numbers and did not add them up.</li><li>The sheet uses a stage name, and the registration uses a legal name, and the two records never meet.</li><li>A producer point got typed into the writer column.</li><li>Someone registered the song from memory before this sheet was signed.</li></ul><p>Fix the conversation first. Then fix the sheet. Then sign again.</p><aside class="blog-takeaway"><strong>Start while it is fresh</strong><span>Enter the writers, check the 100 percent totals, and send the links before you close the session. <a href="${signupUrl}">Create a free account and send your first split sheet →</a></span></aside>`
      }
    ],
    faqs: [
      { question: "What is a songwriter split sheet?", answer: "It is a signed record of who wrote a song and what percentage of the composition each writer owns. Credits, producer points, and master ownership are separate questions." },
      { question: "When should songwriters sign it?", answer: "When the shares are agreed, and before the song is registered or sent out as if the ownership were settled. If the shares are still in dispute, keep a draft instead of signing a guess." },
      { question: "How do three songwriters split a song evenly?", answer: "33.33 plus 33.33 plus 33.33 equals 99.99. Give the last writer 33.34 so the total is 100. Say who is holding that extra hundredth so nobody thinks the split is uneven on purpose." },
      { question: "Is a split sheet maker the same thing as a split sheet?", answer: "No. The split sheet is the record. A maker or other split sheet software is a tool that checks the totals and sends that record for signature. You still choose the percentages." },
      { question: "Can a co writer sign from another city?", answer: "Yes. Send a secure link to their email. They confirm the percentages and sign on their own device. The final PDF waits until the required signatures are in." }
    ],
    sources: ["copyrightMusicians", "copyrightRegistration", "copyrightTransfers", "esignValidity"]
  }
];
