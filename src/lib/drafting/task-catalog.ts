import type {
  LegalDraftFormatStyle,
  LegalDraftMetadata,
  LegalDraftTaskType,
  MatterWorkspace,
} from "@/lib/domain/types";

export type TaskCategory =
  | "Memoranda & Briefs"
  | "Letters"
  | "Litigation & Court Filings"
  | "Transactional & Estate";

export interface LegalTaskSpec {
  taskType: LegalDraftTaskType;
  label: string;
  shortLabel: string;
  category: TaskCategory;
  examFrequency: number;
  defaultFormatStyle: LegalDraftFormatStyle;
  defaultDocumentTitle: string;
  description: string;
  requiredSections: string[];
  submittableElements: string[];
  includesCertificateOfService?: boolean;
  includesVerification?: boolean;
  includesWitnessAttestation?: boolean;
  includesDualSignatures?: boolean;
  includesJudicialSignature?: boolean;
  confidentialBanner?: string;
  aiGuidance: string;
}

export const LEGAL_TASK_CATALOG: Record<LegalDraftTaskType, LegalTaskSpec> = {
  attorney_case_memo: {
    taskType: "attorney_case_memo",
    label: "Attorney Memo",
    shortLabel: "Attorney Memo",
    category: "Memoranda & Briefs",
    examFrequency: 0,
    defaultFormatStyle: "memo_header",
    defaultDocumentTitle: "ATTORNEY MEMO",
    description:
      "A one to two page memo on the facts, the issues and the conclusions, with a link to each source.",
    requiredSections: [
      "I. STATEMENT OF FACTS AND BACKGROUND",
      "II. ANALYSIS OF ISSUES",
      "III. CONCLUSIONS",
    ],
    submittableElements: [],
    aiGuidance:
      "Write at most 900 words in total. State facts in date order. For each issue say what the record supports, what it does not, and what is still needed. After every statement that rests on a document, put a marker such as [1] whose number is the position of the source in \"citations\", starting at 1. Mark client statements as unverified. Do not cite legal authority that is not in the record.",
  },
  draft_complaint: {
    taskType: "draft_complaint",
    label: "Complaint",
    shortLabel: "Complaint",
    category: "Litigation & Court Filings",
    examFrequency: 0,
    defaultFormatStyle: "court_filing",
    defaultDocumentTitle: "COMPLAINT",
    description:
      "A structured complaint: caption, parties, jurisdiction and venue, allegations, causes of action, relief and signature block.",
    requiredSections: [
      "I. PARTIES",
      "II. JURISDICTION AND VENUE",
      "III. FACTUAL ALLEGATIONS",
      "IV. CAUSES OF ACTION",
      "V. REQUEST FOR RELIEF",
    ],
    submittableElements: [
      "Court caption and case number block",
      "Numbered allegations linked to the record",
      "Request for relief",
      "Signature block",
    ],
    aiGuidance:
      "Number every paragraph in one sequence. Allege only facts in the record. Plead client statements without a document on information and belief. After each allegation that rests on a document, put a marker such as [1] whose number is the position of the source in \"citations\", starting at 1. Use bracketed placeholders for addresses, entity types and anything else that is missing.",
  },
  objective_memorandum: {
    taskType: "objective_memorandum",
    label: "Objective Memorandum",
    shortLabel: "Objective Memo",
    category: "Memoranda & Briefs",
    examFrequency: 63,
    defaultFormatStyle: "memo_header",
    defaultDocumentTitle: "MEMORANDUM",
    description:
      "Neutral legal analysis predicting how a court or decision-maker will rule, weighing both favorable and adverse facts and authorities.",
    requiredSections: [
      "I. QUESTIONS PRESENTED",
      "II. BRIEF ANSWERS",
      "III. STATEMENT OF FACTS",
      "IV. DISCUSSION",
      "V. CONCLUSION",
    ],
    submittableElements: [
      "Formal TO / FROM / DATE / RE memorandum header",
      "Neutral Questions Presented & Brief Answers",
      "Chronological, citation-linked Statement of Facts",
      "Balanced CREAC/IRAC Discussion addressing counterarguments",
    ],
    aiGuidance:
      "Write objectively and candidly for a supervising attorney. Analyze both strengths and vulnerabilities (including any contradictions, liability caps, or missing evidence) without advocacy spin.",
  },
  persuasive_brief: {
    taskType: "persuasive_brief",
    label: "Persuasive Brief",
    shortLabel: "Persuasive Brief",
    category: "Memoranda & Briefs",
    examFrequency: 31,
    defaultFormatStyle: "court_filing",
    defaultDocumentTitle: "BRIEF IN SUPPORT OF CLAIM / MOTION",
    description:
      "Court-ready advocacy brief with formal caption, persuasive point headings, legal argument, and certificate of service.",
    requiredSections: [
      "I. INTRODUCTION",
      "II. STATEMENT OF ISSUES",
      "III. STATEMENT OF FACTS",
      "IV. ARGUMENT",
      "V. CONCLUSION AND PRAYER FOR RELIEF",
    ],
    submittableElements: [
      "Two-column court caption & case number block",
      "Advocacy point headings in Argument",
      "Verified exhibit/record citations (Ex. A, p. X)",
      "Counsel signature block & Certificate of Service",
    ],
    includesCertificateOfService: true,
    aiGuidance:
      "Write persuasively on behalf of the client's side (plaintiff/claimant or defendant/respondent). Use assertive, thesis-driven point headings and proactively distinguish adverse facts or defenses.",
  },
  persuasive_demand_letter: {
    taskType: "persuasive_demand_letter",
    label: "Persuasive / Demand Letter",
    shortLabel: "Demand Letter",
    category: "Letters",
    examFrequency: 13,
    defaultFormatStyle: "letterhead",
    defaultDocumentTitle: "FORMAL DEMAND AND NOTICE OF CLAIM",
    description:
      "Formal pre-suit demand or persuasive correspondence asserting facts, contractual/legal basis, itemized relief, and response deadline.",
    requiredSections: [
      "I. PURPOSE OF LETTER AND SUMMARY OF DEMAND",
      "II. FACTUAL BACKGROUND AND BREACH",
      "III. LEGAL BASIS AND ENTITLEMENT TO RELIEF",
      "IV. ITEMIZED DEMAND AND CURE DEADLINE",
      "V. RESERVATION OF RIGHTS",
    ],
    submittableElements: [
      "Sender letterhead, date, delivery method (Certified Mail / Email)",
      "Recipient block & RE: line",
      "Specific dollar demand / cure period deadline",
      "Formal closing, signature block, and enclosures",
    ],
    aiGuidance:
      "Adopt a firm, professional, persuasive tone addressed to opposing counsel or the counterparty. Cite concrete dates, contract terms, cure periods, and verified dollar amounts without overstating unverified facts.",
  },
  opinion_letter: {
    taskType: "opinion_letter",
    label: "Opinion Letter",
    shortLabel: "Opinion Letter",
    category: "Letters",
    examFrequency: 12,
    defaultFormatStyle: "letterhead",
    defaultDocumentTitle: "CONFIDENTIAL LEGAL OPINION AND ADVICE",
    description:
      "Client-facing advisory letter explaining legal rights, exposure, probabilities of success, and practical next steps in plain, candid language.",
    requiredSections: [
      "I. EXECUTIVE SUMMARY AND SHORT ANSWER",
      "II. FACTUAL BACKGROUND AND ASSUMPTIONS",
      "III. LEGAL ANALYSIS AND RISK ASSESSMENT",
      "IV. RECOMMENDED OPTIONS AND NEXT STEPS",
      "V. SCOPE AND LIMITATIONS",
    ],
    submittableElements: [
      "Confidentiality & Attorney-Client Privilege notice",
      "Client address block, RE: line & salutation",
      "Candid assessment of strengths, risks, and liability caps",
      "Actionable recommendations & formal signature block",
    ],
    confidentialBanner: "CONFIDENTIAL ATTORNEY-CLIENT PRIVILEGED COMMUNICATION",
    aiGuidance:
      "Address the client directly in clear, accessible, non-jargon prose while remaining legally rigorous. Candidly evaluate risks, evidentiary gaps, and cost/benefit options.",
  },
  persuasive_memorandum: {
    taskType: "persuasive_memorandum",
    label: "Persuasive Memorandum",
    shortLabel: "Persuasive Memo",
    category: "Memoranda & Briefs",
    examFrequency: 10,
    defaultFormatStyle: "court_filing",
    defaultDocumentTitle: "MEMORANDUM OF POINTS AND AUTHORITIES",
    description:
      "Advocacy memorandum of points and authorities supporting a motion, administrative submission, or settlement position.",
    requiredSections: [
      "I. PRELIMINARY STATEMENT",
      "II. QUESTIONS PRESENTED",
      "III. STATEMENT OF RELEVANT FACTS",
      "IV. LEGAL ARGUMENT",
      "V. CONCLUSION",
    ],
    submittableElements: [
      "Formal court caption (or tribunal/recipient header)",
      "Persuasive framing of Questions Presented",
      "Structured Legal Argument with point headings",
      "Signature block & Certificate of Service",
    ],
    includesCertificateOfService: true,
    aiGuidance:
      "Write persuasively as a formal Memorandum of Points and Authorities. Frame facts and legal standards favorably while addressing foreseeable counterarguments.",
  },
  draft_agreement_contract: {
    taskType: "draft_agreement_contract",
    label: "Draft Agreement / Contract",
    shortLabel: "Agreement / Contract",
    category: "Transactional & Estate",
    examFrequency: 3,
    defaultFormatStyle: "instrument",
    defaultDocumentTitle: "SETTLEMENT AND MUTUAL RELEASE / SERVICES AGREEMENT",
    description:
      "Execution-ready agreement or contract amendment with Preamble, Recitals, numbered operative covenants, remedies, and dual signature blocks.",
    requiredSections: [
      "PREAMBLE AND PARTIES",
      "RECITALS",
      "ARTICLE 1. DEFINITIONS AND SCOPE",
      "ARTICLE 2. CONSIDERATION AND PAYMENT TERMS",
      "ARTICLE 3. COVENANTS, NOTICE, AND CURE",
      "ARTICLE 4. REPRESENTATIONS, WARRANTIES, AND LIABILITY",
      "ARTICLE 5. DISPUTE RESOLUTION AND GENERAL PROVISIONS",
    ],
    submittableElements: [
      "Formal title, Effective Date, and identified Parties",
      "WHEREAS recitals & NOW, THEREFORE consideration clause",
      "Numbered operative Articles aligned to governing law & caps",
      "IN WITNESS WHEREOF dual execution signature blocks",
    ],
    includesDualSignatures: true,
    aiGuidance:
      "Draft clear, unambiguous, enforceable contract prose using numbered articles and defined terms. Reflect the parties, jurisdiction, payment terms, cure periods, and liability caps from the workspace, using [BRACKETED PLACEHOLDERS] for any missing terms.",
  },
  draft_closing_argument: {
    taskType: "draft_closing_argument",
    label: "Draft Closing Argument",
    shortLabel: "Closing Argument",
    category: "Litigation & Court Filings",
    examFrequency: 3,
    defaultFormatStyle: "court_filing",
    defaultDocumentTitle: "CLOSING ARGUMENT",
    description:
      "Trial-ready closing argument weaving case theme, exhibit citations, element-by-element proof, rebuttal, and requested verdict or judgment.",
    requiredSections: [
      "I. OPENING THEME AND THEORY OF THE CASE",
      "II. WHAT THE EVIDENCE AND EXHIBITS SHOW",
      "III. ELEMENT-BY-ELEMENT APPLICATION TO THE BURDEN OF PROOF",
      "IV. REBUTTAL OF OPPOSING PARTY'S POSITION",
      "V. DAMAGES / RELIEF REQUESTED AND CONCLUSION",
    ],
    submittableElements: [
      "Formal trial caption & case number block",
      "Persuasive narrative anchored strictly to admitted exhibits",
      "Explicit burden-of-proof and damages breakdown",
      "Counsel signature block",
    ],
    aiGuidance:
      "Write a compelling, courtroom-ready closing argument grounded exclusively in verified facts and exhibits. Speak persuasively to the factfinder while avoiding any facts outside the record.",
  },
  draft_will: {
    taskType: "draft_will",
    label: "Draft Will",
    shortLabel: "Last Will & Testament",
    category: "Transactional & Estate",
    examFrequency: 2,
    defaultFormatStyle: "instrument",
    defaultDocumentTitle: "LAST WILL AND TESTAMENT",
    description:
      "Formal testamentary instrument with revocation clause, declarations, specific & residuary bequests, executor powers, and self-proving witness/notary execution blocks.",
    requiredSections: [
      "ARTICLE I. REVOCATION OF PRIOR WILLS AND CODICILS",
      "ARTICLE II. FAMILY DECLARATIONS AND DEFINITIONS",
      "ARTICLE III. PAYMENT OF DEBTS, EXPENSES, AND TAXES",
      "ARTICLE IV. SPECIFIC BEQUESTS AND RESIDUARY ESTATE",
      "ARTICLE V. APPOINTMENT AND POWERS OF PERSONAL REPRESENTATIVE",
      "ARTICLE VI. GENERAL AND SURVIVORSHIP PROVISIONS",
    ],
    submittableElements: [
      "Testator declaration & domicile in governing jurisdiction",
      "Operative testamentary Articles with clear [PLACEHOLDERS]",
      "Testator signature block (IN TESTIMONY WHEREOF)",
      "Attestation Clause for two witnesses + Self-Proving Notary block",
    ],
    includesWitnessAttestation: true,
    aiGuidance:
      "Draft formal, valid testamentary language suitable for execution under standard U.S. probate formalities. Use explicit [BRACKETED PLACEHOLDERS] for any testator, beneficiary, fiduciary, or witness details not established in the uploaded records.",
  },
  draft_causes_of_action: {
    taskType: "draft_causes_of_action",
    label: "Draft Causes of Action",
    shortLabel: "Causes of Action",
    category: "Litigation & Court Filings",
    examFrequency: 1,
    defaultFormatStyle: "court_filing",
    defaultDocumentTitle: "COMPLAINT: CAUSES OF ACTION",
    description:
      "Formal civil pleading setting forth numbered jurisdictional, factual, and element-by-element Causes of Action (Counts), Prayer for Relief, and Verification.",
    requiredSections: [
      "I. PARTIES, JURISDICTION, AND VENUE",
      "II. GENERAL FACTUAL ALLEGATIONS",
      "III. FIRST CAUSE OF ACTION",
      "IV. ADDITIONAL CAUSES OF ACTION / ALTERNATIVE COUNTS",
      "V. PRAYER FOR RELIEF",
    ],
    submittableElements: [
      "Formal Court Pleading Caption",
      "Numbered factual & legal paragraphs",
      "Each legal element expressly pleaded per Count",
      "Prayer for Relief, Counsel Signature & Verification",
    ],
    includesVerification: true,
    includesCertificateOfService: true,
    aiGuidance:
      "Draft formal notice/fact-pleading paragraphs (numbered 1, 2, 3...) establishing every prima facie element of each viable cause of action supported by the workspace records.",
  },
  draft_findings_conclusions: {
    taskType: "draft_findings_conclusions",
    label: "Draft Findings of Fact & Conclusions of Law",
    shortLabel: "Findings & Conclusions",
    category: "Litigation & Court Filings",
    examFrequency: 1,
    defaultFormatStyle: "court_filing",
    defaultDocumentTitle: "[PROPOSED] FINDINGS OF FACT AND CONCLUSIONS OF LAW",
    description:
      "Bench-trial submission containing numbered Findings of Fact cited to exhibits, numbered Conclusions of Law, and judicial Order/Judgment signature block.",
    requiredSections: [
      "I. PROCEDURAL POSTURE",
      "II. FINDINGS OF FACT",
      "III. CONCLUSIONS OF LAW",
      "IV. ORDER AND JUDGMENT",
    ],
    submittableElements: [
      "Formal Court Caption & [PROPOSED] Order title",
      "Separately numbered Findings of Fact tied to exhibits",
      "Separately numbered Conclusions of Law applying governing law",
      "Judicial Signature Block (IT IS SO ORDERED) & Submitted By block",
    ],
    includesJudicialSignature: true,
    includesCertificateOfService: true,
    aiGuidance:
      "Draft crisp, neutral-sounding judicial findings of fact (numbered paragraphs citing exact dates, amounts, and exhibits) followed by clear conclusions of law leading to the proposed judgment.",
  },
  draft_interrogatories: {
    taskType: "draft_interrogatories",
    label: "Draft Interrogatories",
    shortLabel: "Interrogatories",
    category: "Litigation & Court Filings",
    examFrequency: 1,
    defaultFormatStyle: "court_filing",
    defaultDocumentTitle: "FIRST SET OF INTERROGATORIES",
    description:
      "Court-ready written discovery propounding Definitions, Instructions, numbered Interrogatories targeting factual gaps/defenses, Respondent Verification, and Certificate of Service.",
    requiredSections: [
      "I. PRELIMINARY STATEMENT AND INSTRUCTIONS",
      "II. DEFINITIONS",
      "III. INTERROGATORIES",
    ],
    submittableElements: [
      "Formal Court Caption & Propounding/Responding Party title",
      "Standard Definitions & Continuing-Duty Instructions",
      "Targeted, single-issue numbered Interrogatories (INTERROGATORY NO. 1...)",
      "Counsel Signature, Certificate of Service & Respondent Verification",
    ],
    includesVerification: true,
    includesCertificateOfService: true,
    aiGuidance:
      "Draft precise, non-compound, objection-resistant Interrogatories targeting the exact factual gaps, contradictions, payment records, notices, and defenses revealed in the workspace.",
  },
};

/** The attorney memo has its own page, so it is not offered here. */
export const LEGAL_TASK_LIST: LegalTaskSpec[] = [
  LEGAL_TASK_CATALOG.draft_complaint,
  LEGAL_TASK_CATALOG.objective_memorandum,
  LEGAL_TASK_CATALOG.persuasive_brief,
  LEGAL_TASK_CATALOG.persuasive_demand_letter,
  LEGAL_TASK_CATALOG.opinion_letter,
  LEGAL_TASK_CATALOG.persuasive_memorandum,
  LEGAL_TASK_CATALOG.draft_agreement_contract,
  LEGAL_TASK_CATALOG.draft_closing_argument,
  LEGAL_TASK_CATALOG.draft_will,
  LEGAL_TASK_CATALOG.draft_causes_of_action,
  LEGAL_TASK_CATALOG.draft_findings_conclusions,
  LEGAL_TASK_CATALOG.draft_interrogatories,
];

export function defaultMetadataForWorkspace(
  ws: MatterWorkspace,
  taskType: LegalDraftTaskType,
  authorName?: string
): LegalDraftMetadata {
  const { matter } = ws;
  const role = matter.clientRole?.role ?? "undetermined";
  const plaintiff =
    role === "defendant" ? matter.opposingParty : matter.clientName;
  const defendant =
    role === "defendant" ? matter.clientName : matter.opposingParty;

  const isClientLetter = taskType === "opinion_letter";
  const isDemandLetter = taskType === "persuasive_demand_letter";

  return {
    courtName:
      matter.courtName ||
      `[SUPERIOR / DISTRICT COURT OF ${(matter.jurisdiction || "STATE").toUpperCase()}]`,
    caseNumber: matter.docketNumber || "[CASE NO. ____________]",
    captionPlaintiff: plaintiff || "[PLAINTIFF / CLAIMANT]",
    captionDefendant: defendant || "[DEFENDANT / RESPONDENT]",
    judgeOrRecipient:
      taskType === "objective_memorandum"
        ? "Supervising Attorney"
        : taskType === "draft_findings_conclusions"
          ? "The Honorable [Judge Name]"
          : undefined,
    authorName: authorName || "[Attorney / Drafter Name]",
    authorTitle: "Counsel of Record",
    firmOrOrg: "[Law Firm / Legal Organization]",
    recipientName: isClientLetter
      ? matter.clientName
      : isDemandLetter
        ? matter.opposingParty
        : undefined,
    recipientAddress: isClientLetter
      ? matter.clientEmail || "[Client Address]"
      : "[Recipient Address / Counsel of Record]",
    deliveryMethod: isDemandLetter
      ? "VIA CERTIFIED MAIL, RETURN RECEIPT REQUESTED & ELECTRONIC MAIL"
      : undefined,
    documentDate: new Date().toISOString().slice(0, 10),
  };
}
