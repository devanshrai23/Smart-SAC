-- The Google account a student connected, by Google's own id for it
ALTER TABLE "User" ADD COLUMN "googleId" TEXT;

CREATE UNIQUE INDEX "User_googleId_key" ON "User"("googleId");

ALTER TYPE "NotificationType" ADD VALUE 'google_connected';
