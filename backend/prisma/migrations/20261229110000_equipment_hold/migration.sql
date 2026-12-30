-- When a student last held an item without collecting it
CREATE TABLE "EquipmentHold" (
    "equipmentId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "heldAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EquipmentHold_pkey" PRIMARY KEY ("equipmentId","userId")
);

CREATE INDEX "EquipmentHold_userId_idx" ON "EquipmentHold"("userId");

ALTER TABLE "EquipmentHold" ADD CONSTRAINT "EquipmentHold_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "Equipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EquipmentHold" ADD CONSTRAINT "EquipmentHold_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
