-- AlterTable
ALTER TABLE "AgentRelationship" ADD COLUMN     "ideologicalSimilarity" DOUBLE PRECISION NOT NULL DEFAULT 0.00,
ADD COLUMN     "influenceStrength" DOUBLE PRECISION NOT NULL DEFAULT 0.50,
ADD COLUMN     "interactionFrequency" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "relationshipDirection" TEXT NOT NULL DEFAULT 'DIRECTED';
