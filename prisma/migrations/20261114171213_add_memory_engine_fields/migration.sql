-- AlterTable
ALTER TABLE "AgentMemory" ADD COLUMN     "accessCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "category" TEXT NOT NULL DEFAULT 'EPISODIC',
ADD COLUMN     "counterpartAgentId" TEXT,
ADD COLUMN     "emotionalValence" DOUBLE PRECISION NOT NULL DEFAULT 0.00,
ADD COLUMN     "interactionId" TEXT,
ADD COLUMN     "isPreserved" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "lastAccessedRound" INTEGER,
ADD COLUMN     "topic" TEXT NOT NULL DEFAULT 'general';

-- CreateIndex
CREATE INDEX "AgentMemory_agentId_category_idx" ON "AgentMemory"("agentId", "category");

-- CreateIndex
CREATE INDEX "AgentMemory_agentId_counterpartAgentId_idx" ON "AgentMemory"("agentId", "counterpartAgentId");

-- CreateIndex
CREATE INDEX "AgentMemory_simulationId_agentId_salience_idx" ON "AgentMemory"("simulationId", "agentId", "salience");
