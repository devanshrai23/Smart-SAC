-- Students who sign up with Google have no password
ALTER TABLE "User" ALTER COLUMN "password" DROP NOT NULL;
