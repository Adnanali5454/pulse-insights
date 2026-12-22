import nodemailer, { type Transporter } from "nodemailer"

/**
 * Outgoing mail.
 *
 * With SMTP_HOST set, mail goes through that SMTP server. Without it, messages are
 * logged instead of sent, so the app works out of the box in development.
 */

let transporter: Transporter | null = null

export function isMailConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST)
}

export function getMailTransporter(): Transporter {
  if (transporter) return transporter
  if (process.env.SMTP_HOST) {
    const port = Number(process.env.SMTP_PORT || 587)
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    })
  } else {
    transporter = nodemailer.createTransport({ jsonTransport: true })
  }
  return transporter
}

export function getFromAddress(): string {
  const email = process.env.MAIL_FROM_EMAIL || "no-reply@example.com"
  const name = process.env.MAIL_FROM_NAME
  return name ? `"${name.replace(/"/g, "")}" <${email}>` : email
}

export interface OutgoingMail {
  to: string
  subject: string
  html: string
  text?: string
  replyTo?: string
  icalEvent?: { filename?: string; method?: string; content: string }
}

export async function sendMail(message: OutgoingMail) {
  const info = await getMailTransporter().sendMail({ from: getFromAddress(), ...message })
  if (!isMailConfigured()) {
    console.log(`[mail] not sent (SMTP_HOST unset): to=${message.to} subject="${message.subject}"`)
  }
  return info
}
