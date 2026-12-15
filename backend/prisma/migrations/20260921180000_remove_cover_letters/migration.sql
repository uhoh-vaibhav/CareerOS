-- DropForeignKey
ALTER TABLE "cover_letters" DROP CONSTRAINT IF EXISTS "cover_letters_profileId_fkey";

-- DropTable
DROP TABLE IF EXISTS "cover_letters";
