from uuid import uuid4
from app.schemas import GenerationRequest
from app.providers.base import GenerationResult, MusicProvider

class DemoProvider(MusicProvider):
    @property
    def name(self) -> str:
        return 'demo'

    async def generate(self, request: GenerationRequest) -> GenerationResult:
        # Deliberately does not synthesize audio; this is a contract/demo provider.
        return GenerationResult(str(uuid4()), 'not_configured', self.name,
            'No audio model is configured. Connect a compatible provider to generate audio.')
