import { z } from 'zod'
import { isIsoDate } from './dates'
import { DEFAULT_PAGE_SIZE, MAX_PERCENT_BP, PAGE_SIZES, PARTY_TYPES, type Openings, type PageQuery, type PartyType, type SortDir } from './types'

export { isIsoDate }

const isoDate = z.string().refine(isIsoDate, 'Enter a valid date')
const optText = (max: number) =>
  z
    .string()
    .max(max)
    .nullable()
    .transform((s) => (s === null || s.trim() === '' ? null : s.trim()))
const id = z.number().int().positive()
/** cap at 1e12 so products of two values stay well inside BigInt → Number range */
const scaled = z.number().int().nonnegative().max(1_000_000_000_000)

export const usernameSchema = z
  .string()
  .trim()
  .min(3, 'Username must be at least 3 characters')
  .max(32)
  .regex(/^[A-Za-z0-9._-]+$/, 'Username may contain letters, digits, dot, dash and underscore only')
export const passwordSchema = z.string().min(6, 'Password must be at least 6 characters').max(128)

export const credentialsSchema = z.object({ username: usernameSchema, password: passwordSchema })
export const loginSchema = z.object({ username: z.string().trim().min(1), password: z.string().min(1) })

export const newUserSchema = z.object({
  username: usernameSchema,
  password: passwordSchema,
  role: z.enum(['admin', 'user'])
})

const openingSchema = z.object({ amountPaisa: scaled, side: z.enum(['Dr', 'Cr']) }).optional()

/**
 * A party: one or more types (a broker or an Other account only on its own), and an opening balance for each account
 * it has (supplier, customer, investor). Openings of types not ticked, and zero ones, are dropped.
 */
export const partySchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required').max(120),
    types: z
      .array(z.enum(['supplier', 'customer', 'investor', 'broker', 'account']))
      .min(1, 'Tick at least one type')
      .max(5)
      .transform((list) => PARTY_TYPES.filter((t) => list.includes(t))),
    phone: optText(40),
    address: optText(300),
    ntnGst: optText(40),
    openings: z
      .object({ supplier: openingSchema, customer: openingSchema, investor: openingSchema })
      .default({}),
    isActive: z.boolean()
  })
  .superRefine((v, ctx) => {
    if (v.types.includes('broker') && v.types.length > 1) {
      ctx.addIssue({ code: 'custom', message: 'A broker cannot also be a supplier, customer or investor', path: ['types'] })
    }
    if (v.types.includes('account') && v.types.length > 1) {
      ctx.addIssue({ code: 'custom', message: 'An Other account cannot also be another type', path: ['types'] })
    }
  })
  .transform((v) => {
    const openings: Openings = {}
    for (const a of ['supplier', 'customer', 'investor'] as const) {
      const o = v.openings[a]
      if (o && o.amountPaisa > 0 && v.types.includes(a as PartyType)) openings[a] = { amountPaisa: o.amountPaisa, side: o.side }
    }
    return { ...v, openings }
  })

/** Trim and collapse runs of spaces, so "40  40 76" and "40 40 76" count as the same quality. */
export const normalizeQualityName = (s: string): string => s.replace(/\s+/g, ' ').trim()

export const qualitySchema = z.object({
  name: z
    .string()
    .transform(normalizeQualityName)
    .pipe(z.string().min(1, 'Quality name is required').max(120, 'Quality name is too long (max 120)')),
  isActive: z.boolean()
})

/** An investor's share of a purchase: 0.01% to 100%, in basis points. */
export const shareBpSchema = z
  .number({ error: 'Enter a share %' })
  .int('Share % can have at most 2 decimals')
  .positive('Share % must be greater than 0')
  .max(10000, 'Share % cannot exceed 100')

const investorSharesSchema = z
  .array(z.object({ investorId: id, shareBp: shareBpSchema }))
  .max(50)
  .superRefine((list, ctx) => {
    const ids = list.map((x) => x.investorId)
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: 'custom', message: 'Each investor can be added only once' })
    }
    if (list.reduce((n, x) => n + x.shareBp, 0) > 10000) {
      ctx.addIssue({ code: 'custom', message: "Investors' shares add up to more than 100%" })
    }
  })

/** Contract no.: trimmed, inner spaces collapsed. */
export const normalizeReference = (s: string): string => s.trim().replace(/\s+/g, ' ')

export const tradeEntrySchema = z
  .object({
    kind: z.enum(['purchase', 'sale']),
    tempSlipDate: isoDate.nullable().optional(),
    originalSlipDate: isoDate.nullable().optional(),
    date: isoDate.optional(),
    reference: optText(60).optional(),
    lotNo: z
      .number()
      .int('Lot No. must be a whole number')
      .positive('Lot No. must be positive')
      .max(2_000_000_000)
      .nullable(),
    po: optText(60),
    partyId: id,
    qualityId: z.number({ error: 'Select a quality' }).int().positive('Select a quality'),
    metersCm: scaled.refine((v) => v > 0, 'Meters must be greater than 0'),
    lShortCm: scaled,
    rejectionCm: scaled,
    ratePaisa: scaled.refine((v) => v > 0, 'Rate must be greater than 0').nullable(),
    gstApplicable: z.boolean(),
    gstRateBp: z.number().int().nonnegative().max(10000, 'GST % cannot exceed 100'),
    remarks: optText(300),
    stockFromEntryId: z.number().int().positive().nullable().optional(),
    investors: investorSharesSchema.optional(),
    saveKey: z.string().min(8).max(64).optional()
  })
  // Older callers send only `date`: it is the original slip date.
  .transform((v) => {
    const slips = v.tempSlipDate !== undefined || v.originalSlipDate !== undefined
    const tempSlipDate = v.tempSlipDate ?? null
    const originalSlipDate = slips ? (v.originalSlipDate ?? null) : (v.date ?? null)
    const { date: _legacy, ...rest } = v
    return { ...rest, tempSlipDate, originalSlipDate, reference: v.reference ? normalizeReference(v.reference) : null }
  })
  .superRefine((v, ctx) => {
    if (!v.tempSlipDate && !v.originalSlipDate) {
      ctx.addIssue({ code: 'custom', message: 'Enter the temporary or the original slip date', path: ['tempSlipDate'] })
    }
    if (v.tempSlipDate && v.originalSlipDate && v.originalSlipDate < v.tempSlipDate) {
      ctx.addIssue({
        code: 'custom',
        message: 'The original slip date cannot be before the temporary slip date',
        path: ['originalSlipDate']
      })
    }
    if (v.originalSlipDate && v.ratePaisa === null) {
      ctx.addIssue({ code: 'custom', message: 'Enter the rate before the original slip date', path: ['ratePaisa'] })
    }
    if (v.kind === 'sale' && v.investors && v.investors.length > 0) {
      ctx.addIssue({ code: 'custom', message: 'Investors apply to purchases only', path: ['investors'] })
    }
    if (v.metersCm - v.lShortCm - v.rejectionCm <= 0) {
      ctx.addIssue({ code: 'custom', message: 'Rejection + L-Short must be less than Meters', path: ['lShortCm'] })
    }
    if (v.kind === 'purchase' && v.stockFromEntryId) {
      ctx.addIssue({ code: 'custom', message: '"Stock from" applies to sales only', path: ['stockFromEntryId'] })
    }
    if (v.kind === 'purchase' && v.po !== null) {
      ctx.addIssue({ code: 'custom', message: 'PO applies to sales only', path: ['po'] })
    }
  })
  .transform((v) => ({
    ...v,
    /** the date the entry is filed under */
    date: (v.originalSlipDate ?? v.tempSlipDate) as string,
    gstRateBp: v.gstApplicable ? v.gstRateBp : 0
  }))

/** Make a bill: one Reference of the party, or entries without a Reference picked by hand. */
export const billSchema = z
  .object({
    kind: z.enum(['purchase', 'sale']),
    partyId: id,
    date: isoDate,
    reference: optText(60).optional(),
    entryIds: z.array(id).max(500, 'A bill can have at most 500 entries').optional()
  })
  .transform((v) => ({
    ...v,
    reference: v.reference ? normalizeReference(v.reference) : null,
    entryIds: [...new Set(v.entryIds ?? [])]
  }))
  .superRefine((v, ctx) => {
    if (v.reference && v.entryIds.length > 0) {
      ctx.addIssue({ code: 'custom', message: 'A bill is for one Reference or for picked entries, not both' })
    }
    if (!v.reference && v.entryIds.length === 0) {
      ctx.addIssue({ code: 'custom', message: 'Select a Reference or tick the entries to bill' })
    }
  })

/** The parsed entry: both slip dates and the Reference are settled, plus the date it is filed under. */
export type ParsedTradeEntry = z.output<typeof tradeEntrySchema>

/** Attach purchases to an investor (or change the investor's share of them). */
export const attachInvestmentsSchema = z.object({
  investorId: id,
  items: z
    .array(z.object({ entryId: id, shareBp: shareBpSchema }))
    .min(1, 'Select at least one purchase')
    .max(500)
    .refine((items) => new Set(items.map((i) => i.entryId)).size === items.length, 'A purchase is listed twice')
})

export const paymentSchema = z
  .object({
    direction: z.enum(['received', 'paid']),
    account: z.enum(['trade', 'investor', 'broker', 'other']).default('trade'),
    date: isoDate,
    partyId: id,
    amountPaisa: scaled.refine((v) => v > 0, 'Amount must be greater than 0'),
    mode: z.enum(['cash', 'bank', 'cheque', 'online']),
    reference: optText(80),
    againstLotNo: z.number().int().positive().max(2_000_000_000).nullable(),
    remarks: optText(300),
    percentBp: z
      .number({ error: 'Enter a percent' })
      .int('Percent can have at most 2 decimals')
      .positive('Percent must be greater than 0')
      .max(MAX_PERCENT_BP, 'Percent cannot exceed 1000')
      .nullable()
      .default(null),
    againstPaymentId: id.nullable().default(null),
    saveKey: z.string().min(8).max(64).optional()
  })
  .superRefine((v, ctx) => {
    if (v.againstLotNo !== null && v.againstPaymentId !== null) {
      ctx.addIssue({ code: 'custom', message: 'A payment can be against a lot or an investor payment, not both', path: ['againstPaymentId'] })
    }
    if (v.percentBp !== null && v.againstLotNo === null && v.againstPaymentId === null) {
      ctx.addIssue({ code: 'custom', message: 'A percent needs a Lot No. or a received payment to apply to', path: ['percentBp'] })
    }
    if (v.againstPaymentId !== null && v.direction !== 'paid') {
      ctx.addIssue({ code: 'custom', message: 'Only a payment paid can be against a received payment', path: ['againstPaymentId'] })
    }
    if (v.againstLotNo !== null && v.account !== 'trade') {
      ctx.addIssue({ code: 'custom', message: 'Only a payment to a supplier or from a customer can be against a lot', path: ['againstLotNo'] })
    }
    if (v.againstPaymentId !== null && v.account !== 'investor') {
      ctx.addIssue({ code: 'custom', message: 'Only a payment to an investor can be for a received payment', path: ['againstPaymentId'] })
    }
    if (v.account === 'broker' && v.direction !== 'paid') {
      ctx.addIssue({ code: 'custom', message: 'Brokers are only paid, not received from', path: ['direction'] })
    }
  })

/** Profit owed to an investor, optionally on one of their received payments (and as a percent of it). */
export const investorProfitSchema = z
  .object({
    date: isoDate,
    investorId: id,
    amountPaisa: scaled.refine((v) => v > 0, 'Amount must be greater than 0'),
    percentBp: z
      .number({ error: 'Enter a percent' })
      .int('Percent can have at most 2 decimals')
      .positive('Percent must be greater than 0')
      .max(MAX_PERCENT_BP, 'Percent cannot exceed 1000')
      .nullable()
      .default(null),
    againstPaymentId: id.nullable().default(null),
    remarks: optText(300)
  })
  .superRefine((v, ctx) => {
    if (v.percentBp !== null && v.againstPaymentId === null) {
      ctx.addIssue({ code: 'custom', message: 'A percent needs a "Received for" payment to apply to', path: ['percentBp'] })
    }
  })

/** Expense categories are named like qualities: spaces collapsed, unique ignoring case. */
export const expenseCategorySchema = z.object({
  name: z
    .string()
    .transform(normalizeQualityName)
    .pipe(z.string().min(1, 'Category name is required').max(80, 'Category name is too long (max 80)')),
  isActive: z.boolean()
})

export const expenseSchema = z.object({
  date: isoDate,
  categoryId: z.number({ error: 'Select a category' }).int().positive('Select a category'),
  amountPaisa: scaled.refine((v) => v > 0, 'Amount must be greater than 0'),
  mode: z.enum(['cash', 'bank', 'cheque', 'online']),
  reference: optText(80),
  remarks: optText(300),
  saveKey: z.string().min(8).max(64).optional()
})

/**
 * An Other entry (an amount owed that is not for cloth). A fixed asset sold names the Other entry
 * that bought it; only a sale does.
 */
export const otherEntrySchema = z
  .object({
    date: isoDate,
    partyId: z.number({ error: 'Select a party' }).int().positive('Select a party').nullable(),
    mode: z.enum(['cash', 'bank', 'cheque', 'online']).nullable().default(null),
    side: z.enum(['Dr', 'Cr']),
    kind: z.enum(['asset', 'other']),
    assetEntryId: id.nullable().default(null),
    amountPaisa: scaled.refine((v) => v > 0, 'Amount must be greater than 0'),
    description: z.string().trim().min(1, 'Enter what it is for').max(200, 'Description is too long (max 200)'),
    saveKey: z.string().min(8).max(64).optional()
  })
  .superRefine((v, ctx) => {
    if (v.partyId === null && v.mode === null) ctx.addIssue({ code: 'custom', message: 'Select a party, or how it was paid', path: ['mode'] })
    if (v.partyId !== null && v.mode !== null) {
      ctx.addIssue({ code: 'custom', message: 'With a party it is owed, not paid at once: record the payment For: Other', path: ['mode'] })
    }
    const sale = v.kind === 'asset' && v.side === 'Dr'
    if (sale && v.assetEntryId === null) ctx.addIssue({ code: 'custom', message: 'Select the asset sold', path: ['assetEntryId'] })
    if (!sale && v.assetEntryId !== null) {
      ctx.addIssue({ code: 'custom', message: 'Only a fixed asset sold names an asset', path: ['assetEntryId'] })
    }
  })

/** A new record to compare with those already saved (Save asks first when one looks the same). */
export const similarQuerySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('entry'), entryKind: z.enum(['purchase', 'sale']), partyId: id, qualityId: id, metersCm: scaled, date: isoDate }),
  z.object({
    kind: z.literal('payment'),
    direction: z.enum(['received', 'paid']),
    account: z.enum(['trade', 'investor', 'broker', 'other']),
    partyId: id,
    amountPaisa: scaled,
    date: isoDate
  }),
  z.object({ kind: z.literal('expense'), categoryId: id, amountPaisa: scaled, date: isoDate }),
  z.object({ kind: z.literal('other'), side: z.enum(['Dr', 'Cr']), partyId: id.nullable(), amountPaisa: scaled, date: isoDate })
])

/** Ask for a party's total on a lot (for a payment's Percent field). */
export const lotTotalSchema = z.object({
  partyId: id,
  lotNo: z.number().int().positive().max(2_000_000_000),
  direction: z.enum(['received', 'paid']),
  excludeId: id.optional()
})

export const settingsSchema = z.object({
  businessName: z.string().trim().max(120),
  businessAddress: z.string().trim().max(300),
  businessPhone: z.string().trim().max(60),
  businessNtn: z.string().trim().max(60).default(''),
  defaultGstBp: z.number().int().min(0).max(10000),
  idleLockMinutes: z.number().int().min(1).max(480),
  reportPaper: z.enum(['A4', 'Legal']),
  openingCashPaisa: scaled.default(0),
  openingBankPaisa: scaled.default(0)
})

/** A page request made safe: page ≥ 1, a known batch size (else the default), asc unless desc. */
export function cleanPageQuery(q: Partial<PageQuery> | undefined): PageQuery & { offset: number } {
  const pageSize = (PAGE_SIZES as readonly number[]).includes(Number(q?.pageSize)) ? Number(q!.pageSize) : DEFAULT_PAGE_SIZE
  const page = Number.isInteger(q?.page) && q!.page! >= 1 ? Math.min(q!.page!, 1_000_000) : 1
  const sort: SortDir = q?.sort === 'desc' ? 'desc' : 'asc'
  return { page, pageSize, sort, offset: (page - 1) * pageSize }
}

/** Turn a zod error into one readable sentence. */
export function firstIssue(err: z.ZodError): string {
  const issue = err.issues[0]
  return issue ? issue.message : 'Invalid input'
}
