"""Bearer token authentication dependency for FastAPI routes."""

#CHECKS FOR AUTHORIZATION BEFORE ANY REQUEST

from fastapi import Header, HTTPException, status

from supabase_client import supabase


def get_current_doctor_id(authorization: str | None = Header(default=None)) -> str:
    """Verify the Supabase JWT from Authorization header and return the user ID."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid Authorization header.",
        )

    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing access token.",
        )

    try:
        user_response = supabase.auth.get_user(token)
        user = user_response.user
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token.",
        )

    if not user or not user.id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token.",
        )

    return str(user.id)
