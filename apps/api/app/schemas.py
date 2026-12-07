from pydantic import BaseModel, Field

class GenerationRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=2000)
    duration_seconds: int = Field(default=30, ge=5, le=300)
    instrumental: bool = True

class GenerationResponse(BaseModel):
    id: str
    status: str
    provider: str
    message: str
