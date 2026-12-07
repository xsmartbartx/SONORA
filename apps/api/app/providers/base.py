from abc import ABC, abstractmethod
from dataclasses import dataclass
from app.schemas import GenerationRequest

@dataclass
class GenerationResult:
    job_id: str
    status: str
    provider: str
    message: str

class MusicProvider(ABC):
    @property
    @abstractmethod
    def name(self) -> str: ...

    @abstractmethod
    async def generate(self, request: GenerationRequest) -> GenerationResult: ...
