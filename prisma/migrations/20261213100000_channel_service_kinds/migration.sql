-- Message channels get an assistant slot like the website services.
ALTER TYPE "WebServiceKind" ADD VALUE IF NOT EXISTS 'WHATSAPP';
ALTER TYPE "WebServiceKind" ADD VALUE IF NOT EXISTS 'EMAIL';
