-- Staff lent the item although the student was blocked from borrowing
ALTER TABLE "Loan" ADD COLUMN "overrodeBlock" BOOLEAN NOT NULL DEFAULT false;
