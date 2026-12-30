-- A student who doesn't want messages from another one
CREATE TABLE "StudentBlock" (
    "blockerId" TEXT NOT NULL,
    "blockedId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudentBlock_pkey" PRIMARY KEY ("blockerId","blockedId")
);

CREATE INDEX "StudentBlock_blockedId_idx" ON "StudentBlock"("blockedId");

ALTER TABLE "StudentBlock" ADD CONSTRAINT "StudentBlock_blockerId_fkey" FOREIGN KEY ("blockerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudentBlock" ADD CONSTRAINT "StudentBlock_blockedId_fkey" FOREIGN KEY ("blockedId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
