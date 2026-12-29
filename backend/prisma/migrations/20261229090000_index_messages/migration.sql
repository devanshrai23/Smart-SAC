-- Every student page now shows the unread chat count, and without an index each one read the whole table

-- CreateIndex
CREATE INDEX "Message_receiverId_senderId_idx" ON "Message"("receiverId", "senderId");
