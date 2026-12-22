-- Where a business's customers are: us | eu | asia. Null = not asked yet.
ALTER TABLE "Tenant" ADD COLUMN "region" VARCHAR(8);
