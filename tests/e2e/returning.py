"""Init script for browser tests that are about something other than the first-run tutorial:
marks this browser as belonging to a returning player (tutorial already done), without touching a save that exists."""
RETURNING = """try { if (!localStorage.getItem('ddg.progress.v1')) localStorage.setItem('ddg.progress.v1', JSON.stringify({ tutorial: 'done' })) } catch (e) {}"""

def pick(page, group, value):
    """Choose one of the menu's option cards (`route`, `room-route`, `difficulty`…) the way a player does: by its label."""
    page.locator(f'label:has(#{group}-{value})').click()
