from typing import Protocol


class Authors(Protocol):
    def by_id(self, author_id: int) -> str | None: ...

    def by_ids(self, author_ids: set[int]) -> dict[int, str]: ...


def feed(posts: list[dict], authors: Authors) -> list[str]:
    lines = []
    for post in posts:
        author = authors.by_id(post["author_id"]) or "Deleted user"
        lines.append(f"{post['title']} by {author}")
    return lines
