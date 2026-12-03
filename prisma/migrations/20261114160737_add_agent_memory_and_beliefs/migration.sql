-- AlterTable
ALTER TABLE "Agent" ADD COLUMN     "beliefs" TEXT NOT NULL DEFAULT '[]',
ADD COLUMN     "goals" TEXT NOT NULL DEFAULT '[]',
ADD COLUMN     "motivations" TEXT NOT NULL DEFAULT '[]';

-- CreateTable
CREATE TABLE "AgentMemory" (
    "id" TEXT NOT NULL,
    "simulationId" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "roundNumber" INTEGER NOT NULL,
    "memoryType" TEXT NOT NULL DEFAULT 'INTERACTION',
    "content" TEXT NOT NULL,
    "salience" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "sentimentShift" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentMemory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AgentMemory_simulationId_agentId_idx" ON "AgentMemory"("simulationId", "agentId");

-- CreateIndex
CREATE INDEX "AgentMemory_agentId_roundNumber_idx" ON "AgentMemory"("agentId", "roundNumber");

-- AddForeignKey
ALTER TABLE "AgentMemory" ADD CONSTRAINT "AgentMemory_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
