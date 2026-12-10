import { z } from 'zod'
import { isIsoDate } from './dates'
import { DEFAULT_PAGE_SIZE, MAX_PERCENT_BP, PAGE_SIZES, type PageQuery, type SortDir } from './types'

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

export const partySchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  type: z.enum(['supplier', 'customer', 'both', 'investor']),
  phone: optText(40),
  address: optText(300),
  ntnGst: optText(40),
  openingBalancePaisa: scaled,
  openingSide: z.enum(['Dr', 'Cr']),
  isActive: z.boolean()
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

export const tradeEntrySchema = z
  .object({
    kind: z.enum(['purchase', 'sale']),
    date: isoDate,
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
    ratePaisa: scaled.refine((v) => v > 0, 'Rate must be greater than 0'),
    gstApplicable: z.boolean(),
    gstRateBp: z.number().int().nonnegative().max(10000, 'GST % cannot exceed 100'),
    remarks: optText(300),
    investors: investorSharesSchema.optional()
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'sale' && v.investors && v.investors.length > 0) {
      ctx.addIssue({ code: 'custom', message: 'Investors apply to purchases only', path: ['investors'] })
    }
    if (v.metersCm - v.lShortCm - v.rejectionCm <= 0) {
      ctx.addIssue({ code: 'custom', message: 'Rejection + L-Short must be less than Meters', path: ['lShortCm'] })
    }
    if (v.kind === 'purchase' && v.po !== null) {
      ctx.addIssue({ code: 'custom', message: 'PO applies to sales only', path: ['po'] })
    }
  })
  .transform((v) => ({ ...v, gstRateBp: v.gstApplicable ? v.gstRateBp : 0 }))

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
    againstPaymentId: id.nullable().default(null)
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
  })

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
  defaultGstBp: z.number().int().min(0).max(10000),
  idleLockMinutes: z.number().int().min(1).max(480),
  reportPaper: z.enum(['A4', 'Legal'])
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
