-- How many codes each inbox got today
CREATE TABLE "EmailCodeCount" (
    "email" TEXT NOT NULL,
    "sent" INTEGER NOT NULL,
    "since" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailCodeCount_pkey" PRIMARY KEY ("email")
);

-- Codes are stored hashed from now on. The open ones are plain text and can't match a hash, so remove them:
-- anyone waiting on one asks for a new code.
UPDATE "User" SET "emailVerificationToken" = NULL, "passwordResetToken" = NULL
WHERE "emailVerificationToken" IS NOT NULL OR "passwordResetToken" IS NOT NULL;
UPDATE "Admin" SET "emailVerificationToken" = NULL WHERE "emailVerificationToken" IS NOT NULL;
